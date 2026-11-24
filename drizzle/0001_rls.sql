-- Row-Level Security: isolasi antar-institusi ditegakkan oleh Postgres itu sendiri.
--
-- Model:
--   * Migrasi/seed berjalan sebagai OWNER (superuser/BYPASSRLS), aplikasi berjalan sebagai
--     peran `portal_app` yang BUKAN superuser, tanpa BYPASSRLS, dan bukan pemilik tabel.
--   * Setiap transaksi aplikasi memulai dengan set_config('app.institusi_id', <uuid>, true)
--     (lihat withTenant() di src/db/tenant.ts). Tanpa konteks itu, kebijakan menghasilkan NULL
--     sehingga TIDAK ADA baris yang terlihat/tertulis (fail-closed).
--   * Pencarian SEBELUM tenant diketahui (login, webhook, API key) memakai fungsi
--     SECURITY DEFINER yang sempit, bukan membuka tabel.
--
-- Catatan: peran owner harus superuser atau BYPASSRLS (fungsi definer berjalan sebagai owner).

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'portal_app') THEN
    -- NOLOGIN di sini; `npm run db:migrate` mengaktifkan LOGIN + kata sandi dari env.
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

-- Hak akses minimal per tabel (least privilege). Tidak ada TRUNCATE/DDL untuk aplikasi.
GRANT SELECT ON institusi TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON users, mahasiswa TO portal_app;
--> statement-breakpoint
GRANT SELECT ON semester TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON tagihan, periode_krs, api_keys, webhook_events TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kelas TO portal_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON krs_item TO portal_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE webhook_events_id_seq TO portal_app;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_current_institusi() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.institusi_id', true), '')::uuid $$;
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users','mahasiswa','semester','tagihan','kelas',
    'periode_krs','krs_item','api_keys','webhook_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL TO portal_app
         USING (institusi_id = (SELECT app_current_institusi()))
         WITH CHECK (institusi_id = (SELECT app_current_institusi()))', t);
  END LOOP;
END $$;
--> statement-breakpoint

-- institusi: tenant hanya boleh membaca barisnya sendiri (memuat hmac_secret).
ALTER TABLE institusi ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE institusi FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS tenant_isolation ON institusi;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON institusi FOR SELECT TO portal_app
  USING (id = (SELECT app_current_institusi()));
--> statement-breakpoint

-- Audit webhook dari pengirim yang tidak bisa dikaitkan ke institusi mana pun
-- (bukan JSON, institusi tak dikenal) boleh DITULIS, tetapi tidak bisa DIBACA tenant mana pun.
DROP POLICY IF EXISTS untenanted_insert ON webhook_events;
--> statement-breakpoint
CREATE POLICY untenanted_insert ON webhook_events FOR INSERT TO portal_app
  WITH CHECK (institusi_id IS NULL);
--> statement-breakpoint

-- Fungsi pencarian pra-tenant. Mengembalikan hanya kolom yang diperlukan.
CREATE OR REPLACE FUNCTION auth_find_user_by_email(p_email text)
RETURNS TABLE (id uuid, institusi_id uuid, email text, nama text, role public.role, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.institusi_id, u.email, u.nama, u.role, u.password_hash
  FROM users u WHERE u.email = p_email LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_user(p_id uuid)
RETURNS TABLE (id uuid, institusi_id uuid, nama text, email text, role public.role, institusi_nama text, institusi_kode text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.institusi_id, u.nama, u.email, u.role, i.nama, i.kode
  FROM users u JOIN institusi i ON i.id = u.institusi_id WHERE u.id = p_id
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_institusi_by_kode(p_kode text)
RETURNS TABLE (id uuid, kode text, nama text, hmac_secret text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT i.id, i.kode, i.nama, i.hmac_secret FROM institusi i WHERE i.kode = p_kode LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION auth_find_api_key(p_hash text)
RETURNS TABLE (id uuid, institusi_id uuid, revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT k.id, k.institusi_id, k.revoked_at FROM api_keys k WHERE k.key_hash = p_hash LIMIT 1
$$;
--> statement-breakpoint
-- users.email unik GLOBAL; import perlu tahu apakah email sudah dipakai di institusi mana pun.
CREATE OR REPLACE FUNCTION auth_emails_taken(p_emails text[])
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$ SELECT u.email FROM users u WHERE u.email = ANY(p_emails) $$;
--> statement-breakpoint

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'auth_find_user_by_email(text)', 'auth_find_user(uuid)', 'auth_find_institusi_by_kode(text)',
    'auth_find_api_key(text)', 'auth_emails_taken(text[])'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO portal_app', f);
  END LOOP;
END $$;
