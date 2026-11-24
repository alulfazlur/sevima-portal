/** Helper HTTP untuk API mitra (dipakai oleh route handler /api/v1). */

export function extractApiKey(request: Request) {
  const auth = request.headers.get("authorization");
  return auth?.toLowerCase().startsWith("bearer ")
    ? auth.slice(7).trim()
    : request.headers.get("x-api-key");
}

export const tanpaCache = { "Cache-Control": "no-store" };

export function unauthorizedResponse() {
  return Response.json(
    { error: "unauthorized", message: "API key tidak ada, tidak valid, atau sudah dicabut." },
    { status: 401, headers: { ...tanpaCache, "WWW-Authenticate": "Bearer" } },
  );
}
