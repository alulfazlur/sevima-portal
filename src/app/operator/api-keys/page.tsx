import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { listApiKeys } from "@/server/apikeys";
import { CreateKeyForm, RevokeButton } from "./keys-panel";

export const metadata: Metadata = { title: "API mitra" };

export default async function ApiKeysPage() {
  const { ctx } = await requireUser("operator");
  const keys = await listApiKeys(ctx);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="rise">
        <p className="eyebrow">Operator kampus</p>
        <h1 className="mt-2 text-4xl md:text-5xl">API mitra</h1>
        <p className="mt-3 max-w-prose text-sm text-muted-foreground">
          Key hanya memberi akses baca ke data mahasiswa kampus ini (NIM, nama, prodi, status UKT, KRS).
          Email dan data pribadi lain tidak ikut keluar.
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg border bg-card p-3 font-mono text-xs leading-relaxed">
{`curl -H "Authorization: Bearer mk_…" \\
  https://<alamat-portal>/api/v1/students?limit=50`}
        </pre>
      </header>

      <div className="rise" style={{ "--i": 1 } as React.CSSProperties}>
        <CreateKeyForm />
      </div>

      <div className="rise overflow-hidden rounded-xl border bg-card" style={{ "--i": 2 } as React.CSSProperties}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                {["Mitra", "Key", "Dibuat", "Terakhir dipakai", ""].map((h, i) => (
                  <th key={i} scope="col" className="eyebrow px-4 py-3 font-medium">
                    {h || <span className="sr-only">Aksi</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {keys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-14 text-center text-muted-foreground">
                    Belum ada API key.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className={k.revokedAt ? "text-muted-foreground" : undefined}>
                    <td className="px-4 py-3 font-medium">{k.partnerName}</td>
                    <td className="px-4 py-3 font-mono text-xs">{k.prefix}…</td>
                    <td className="px-4 py-3">{formatDateTime(k.createdAt)}</td>
                    <td className="px-4 py-3">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : "Belum pernah"}</td>
                    <td className="px-4 py-3 text-right">
                      {k.revokedAt ? (
                        <span className="text-xs font-medium text-expired">Dicabut</span>
                      ) : (
                        <RevokeButton id={k.id} name={k.partnerName} />
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
