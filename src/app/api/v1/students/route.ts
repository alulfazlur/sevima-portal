import { z } from "zod";
import { authenticateApiKey, getPartnerData } from "@/server/apikeys";
import { extractApiKey, noCache, unauthorizedResponse } from "@/server/partner";

const query = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(20).optional(),
});

/**
 * Read-only API for partners. Only GET is exported, so other methods
 * are answered with 405 by Next automatically. The institution is determined by the API key.
 *
 *   GET /api/v1/students?limit=50&cursor=<last student number>
 *   Authorization: Bearer mk_...
 */
export async function GET(request: Request) {
  const auth = await authenticateApiKey(extractApiKey(request));
  if (!auth) return unauthorizedResponse();

  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_query", message: parsed.error.issues[0]?.message },
      { status: 400, headers: noCache },
    );
  }

  const { data, nextCursor } = await getPartnerData(auth.institutionId, parsed.data);
  return Response.json({ data, next_cursor: nextCursor }, { headers: noCache });
}
