import { authenticateApiKey, getPartnerData } from "@/server/apikeys";
import { extractApiKey, noCache, unauthorizedResponse } from "@/server/partner";

/** GET /api/v1/students/{studentNumber}: one student of the key owner's institution. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/students/[studentNumber]">) {
  const auth = await authenticateApiKey(extractApiKey(request));
  if (!auth) return unauthorizedResponse();

  const { studentNumber } = await ctx.params;
  const { data } = await getPartnerData(auth.institutionId, { studentNumber: studentNumber.slice(0, 20), limit: 1 });
  if (data.length === 0) {
    return Response.json({ error: "not_found", message: "Mahasiswa tidak ditemukan." }, { status: 404, headers: noCache });
  }
  return Response.json({ data: data[0] }, { headers: noCache });
}
