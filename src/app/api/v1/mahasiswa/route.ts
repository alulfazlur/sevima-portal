import { z } from "zod";
import { authenticateApiKey, getPartnerData } from "@/server/apikeys";
import { extractApiKey, tanpaCache, unauthorizedResponse } from "@/server/partner";

const query = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(20).optional(),
});

/**
 * API read-only untuk mitra. Hanya GET yang diekspor, jadi metode lain
 * otomatis dijawab 405 oleh Next. Institusi ditentukan oleh API key.
 *
 *   GET /api/v1/mahasiswa?limit=50&cursor=<nim terakhir>
 *   Authorization: Bearer mk_...
 */
export async function GET(request: Request) {
  const auth = await authenticateApiKey(extractApiKey(request));
  if (!auth) return unauthorizedResponse();

  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_query", message: parsed.error.issues[0]?.message },
      { status: 400, headers: tanpaCache },
    );
  }

  const { data, nextCursor } = await getPartnerData(auth.institusiId, parsed.data);
  return Response.json({ data, next_cursor: nextCursor }, { headers: tanpaCache });
}
