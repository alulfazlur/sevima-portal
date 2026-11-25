-- Row-Level Security: tenant isolation enforced by Postgres itself.
--
-- Model:
--   * Migrations/seed run as the OWNER (superuser/BYPASSRLS); the application runs as the
--     `portal_app` role, which is NOT a superuser, has no BYPASSRLS, and does not own the tables.
--   * Every application transaction starts with set_config('app.institution_id', <uuid>, true)
--     (see withTenant() in src/db/tenant.ts). Without that context the policies evaluate to NULL,
--     so NO rows are visible or writable (fail-closed).
--   * Lookups BEFORE the tenant is known (login, webhook, API key) use narrow SECURITY DEFINER
--     functions instead of opening the tables.
--
-- Note: the owner role must be a superuser or have BYPASSRLS (definer functions run as the owner).

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'portal_app') THEN
    -- NOLOGIN here; `npm run db:migrate` enables LOGIN with the password from the environment.
    CREATE ROLE portal_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO portal_app', current_database());
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO portal_app;
--> statement-breakpoint

-- Least privilege per table. The application gets no TRUNCATE/DDL rights.
GRANT SELECT ON institutions TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON users, students TO portal_app;
--> statement-breakpoint
GRANT SELECT ON semesters TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON invoices, enrollment_periods, api_keys, webhook_events TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON classes TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON enrollment_items TO portal_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE webhook_events_id_seq TO portal_app;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_current_institution() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.institution_id', true), '')::uuid $$;
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','students','semesters','invoices','classes',
    'enrollment_periods','enrollment_items','api_keys','webhook_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO portal_app
         USING (institution_id = (SELECT app_current_institution()))
         WITH CHECK (institution_id = (SELECT app_current_institution()))', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- institutions: a tenant may only read its own row (it holds hmac_secret).
ALTER TABLE institutions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE institutions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON institutions;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON institutions FOR SELECT TO portal_app
  USING (id = (SELECT app_current_institution()));
--> statement-breakpoint

-- Webhook audit rows from senders that cannot be tied to any institution (not JSON, unknown
-- institution) may be WRITTEN but can never be READ by any tenant.
DROP POLICY IF EXISTS untenanted_insert ON webhook_events;
--> statement-breakpoint
CREATE POLICY untenanted_insert ON webhook_events FOR INSERT TO portal_app
  WITH CHECK (institution_id IS NULL);
--> statement-breakpoint

-- Pre-tenant lookup functions. They return only the columns that are needed.
CREATE OR REPLACE FUNCTION auth_find_user_by_email(p_email text)
RETURNS TABLE (id uuid, institution_id uuid, email text, name text, role public.role, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.institution_id, u.email, u.name, u.role, u.password_hash
  FROM users u WHERE u.email = p_email LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_user(p_id uuid)
RETURNS TABLE (id uuid, institution_id uuid, name text, email text, role public.role, institution_name text, institution_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.institution_id, u.name, u.email, u.role, i.name, i.code
  FROM users u JOIN institutions i ON i.id = u.institution_id WHERE u.id = p_id
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_institution_by_code(p_code text)
RETURNS TABLE (id uuid, code text, name text, hmac_secret text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT i.id, i.code, i.name, i.hmac_secret FROM institutions i WHERE i.code = p_code LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_api_key(p_hash text)
RETURNS TABLE (id uuid, institution_id uuid, revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT k.id, k.institution_id, k.revoked_at FROM api_keys k WHERE k.key_hash = p_hash LIMIT 1
$$;
--> statement-breakpoint
-- users.email is GLOBALLY unique; import needs to know whether an email is used by any institution.
CREATE OR REPLACE FUNCTION auth_emails_taken(p_emails text[])
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT u.email FROM users u WHERE u.email = ANY(p_emails) $$;
--> statement-breakpoint

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'auth_find_user_by_email(text)', 'auth_find_user(uuid)', 'auth_find_institution_by_code(text)',
    'auth_find_api_key(text)', 'auth_emails_taken(text[])'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO portal_app', f);
  END LOOP;
END $$;
