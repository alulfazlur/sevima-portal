import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/db/client";
import { findApiKeyByHash, withTenant } from "@/db/tenant";
import { apiKeys, classes, enrollmentItems, students, semesters, invoices } from "@/db/schema";
import { AppError, requireRole, type Ctx } from "./core";

const KEY_PREFIX = "mk_";

/** A fast hash (SHA-256) is enough because the key is 256-bit random, not a human-made password. */
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

const partnerName = z.string().trim().min(2, "Nama mitra minimal 2 karakter.").max(80);

/**
 * Creates an API key for one partner. The full key is returned ONLY this once;
 * only the hash and prefix are stored.
 */
export async function createApiKey(ctx: Ctx, name: string) {
  requireRole(ctx, "operator");
  const key = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  const parsedName = partnerName.parse(name);
  const [row] = await withTenant(ctx.institutionId, (tx) =>
    tx
      .insert(apiKeys)
      .values({
        institutionId: ctx.institutionId,
        partnerName: parsedName,
        prefix: key.slice(0, 11),
        keyHash: hashKey(key),
      })
      .returning({ id: apiKeys.id, prefix: apiKeys.prefix, partnerName: apiKeys.partnerName }),
  );
  return { ...row, key };
}

export async function listApiKeys(ctx: Ctx) {
  requireRole(ctx, "operator");
  return withTenant(ctx.institutionId, (tx) =>
    tx
      .select({
        id: apiKeys.id,
        partnerName: apiKeys.partnerName,
        prefix: apiKeys.prefix,
        createdAt: apiKeys.createdAt,
        revokedAt: apiKeys.revokedAt,
        lastUsedAt: apiKeys.lastUsedAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.institutionId, ctx.institutionId))
      .orderBy(desc(apiKeys.createdAt)),
  );
}

export async function revokeApiKey(ctx: Ctx, id: string) {
  requireRole(ctx, "operator");
  const [row] = await withTenant(ctx.institutionId, (tx) =>
    tx
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(apiKeys.institutionId, ctx.institutionId), eq(apiKeys.id, id), isNull(apiKeys.revokedAt)),
      )
      .returning({ id: apiKeys.id }),
  );
  if (!row) throw new AppError("key_not_found", "API key tidak ditemukan atau sudah dicabut.", 404);
}

/**
 * Authenticates a partner key. The institution ALWAYS comes from the key row in the
 * database; a partner cannot choose an institution via any parameter.
 * The initial lookup uses a definer function (tenant not yet known); after that
 * all writes run in the tenant context of that key.
 */
export async function authenticateApiKey(rawKey: string | null | undefined) {
  if (!rawKey || !rawKey.startsWith(KEY_PREFIX) || rawKey.length > 128) return null;
  const k = await findApiKeyByHash(hashKey(rawKey));
  if (!k || k.revoked_at) return null;

  // Record last use at most once per minute so a read does not become a write.
  await withTenant(k.institution_id, (tx) =>
    tx
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(
        and(
          eq(apiKeys.institutionId, k.institution_id),
          eq(apiKeys.id, k.id),
          or(isNull(apiKeys.lastUsedAt), sql`${apiKeys.lastUsedAt} < now() - interval '1 minute'`),
        ),
      ),
  );
  return { keyId: k.id, institutionId: k.institution_id };
}

export type PartnerData = {
  studentNumber: string;
  name: string;
  studyProgram: string;
  cohortYear: number;
  semester: string | null;
  tuition: { number: string; status: "unpaid" | "paid" | "expired" } | null;
  enrollment: { totalCredits: number; classes: { code: string; courseName: string; credits: number }[] };
};

const MAX_LIMIT = 100;

/**
 * Data for partners: ONLY what is needed (academic identity, UKT status,
 * current-semester enrollment). Email, internal ids, invoice amounts, and user accounts
 * never leave. Three fixed queries, no N+1.
 */
async function queryPartnerData(
  tx: Tx,
  institutionId: string,
  opts: { studentNumber?: string; cursor?: string; limit?: number } = {},
): Promise<{ data: PartnerData[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), MAX_LIMIT);

  const rows = await tx
    .select({
      id: students.id,
      studentNumber: students.studentNumber,
      name: students.name,
      studyProgram: students.studyProgram,
      cohortYear: students.cohortYear,
    })
    .from(students)
    .where(
      and(
        eq(students.institutionId, institutionId),
        opts.studentNumber ? eq(students.studentNumber, opts.studentNumber) : undefined,
        opts.cursor ? gt(students.studentNumber, opts.cursor) : undefined,
      ),
    )
    .orderBy(asc(students.studentNumber))
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  if (page.length === 0) return { data: [], nextCursor: null };
  const ids = page.map((r) => r.id);

  const [sem] = await tx
    .select()
    .from(semesters)
    .where(and(eq(semesters.institutionId, institutionId), eq(semesters.isCurrent, true)));

  const invoiceRows = sem
    ? await tx
        .select({ studentId: invoices.studentId, number: invoices.number, status: invoices.status })
        .from(invoices)
        .where(
          and(
            eq(invoices.institutionId, institutionId),
            eq(invoices.semesterId, sem.id),
            inArray(invoices.studentId, ids),
          ),
        )
    : [];

  const enrollmentRows = sem
    ? await tx
        .select({
          studentId: enrollmentItems.studentId,
          code: classes.code,
          courseName: classes.courseName,
          credits: classes.credits,
        })
        .from(enrollmentItems)
        .innerJoin(classes, and(eq(classes.institutionId, enrollmentItems.institutionId), eq(classes.id, enrollmentItems.classId)))
        .where(
          and(
            eq(enrollmentItems.institutionId, institutionId),
            eq(classes.semesterId, sem.id),
            inArray(enrollmentItems.studentId, ids),
          ),
        )
        .orderBy(asc(classes.code))
    : [];

  const invoiceByStudent = new Map(invoiceRows.map((t) => [t.studentId, t]));
  const enrollmentsByStudent = new Map<string, typeof enrollmentRows>();
  for (const k of enrollmentRows) enrollmentsByStudent.set(k.studentId, [...(enrollmentsByStudent.get(k.studentId) ?? []), k]);

  const data = page.map<PartnerData>((m) => {
    const t = invoiceByStudent.get(m.id);
    const items = (enrollmentsByStudent.get(m.id) ?? []).map((k) => ({ code: k.code, courseName: k.courseName, credits: k.credits }));
    return {
      studentNumber: m.studentNumber,
      name: m.name,
      studyProgram: m.studyProgram,
      cohortYear: m.cohortYear,
      semester: sem?.name ?? null,
      tuition: t ? { number: t.number, status: t.status } : null,
      enrollment: { totalCredits: items.reduce((n, i) => n + i.credits, 0), classes: items },
    };
  });

  return { data, nextCursor: hasMore ? page[page.length - 1].studentNumber : null };
}

export async function getPartnerData(
  institutionId: string,
  opts: { studentNumber?: string; cursor?: string; limit?: number } = {},
): Promise<{ data: PartnerData[]; nextCursor: string | null }> {
  return withTenant(institutionId, (tx) => queryPartnerData(tx, institutionId, opts));
}
