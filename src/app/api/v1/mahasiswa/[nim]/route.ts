import { autentikasiApiKey, dataMitra } from "@/server/apikeys";
import { ambilKey, tanpaCache, tidakSah } from "@/server/partner";

/** GET /api/v1/mahasiswa/{nim}: satu mahasiswa milik institusi pemilik key. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/mahasiswa/[nim]">) {
  const auth = await autentikasiApiKey(ambilKey(request));
  if (!auth) return tidakSah();

  const { nim } = await ctx.params;
  const { data } = await dataMitra(auth.institusiId, { nim: nim.slice(0, 20), limit: 1 });
  if (data.length === 0) {
    return Response.json({ error: "not_found", message: "Mahasiswa tidak ditemukan." }, { status: 404, headers: tanpaCache });
  }
  return Response.json({ data: data[0] }, { headers: tanpaCache });
}
