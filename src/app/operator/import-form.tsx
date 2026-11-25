"use client";

import { Download, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ImportResult } from "@/server/import";
import { importAction } from "./actions";

function downloadCredentials(rows: ImportResult["credentials"]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const csv = [
    "nim,nama,email,password_sementara",
    ...rows.map((r) => [r.studentNumber, r.name, r.email, r.temporaryPassword].map(esc).join(",")),
  ].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "kredensial-sementara.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportForm() {
  const [pending, start] = useTransition();
  const [result, setHasil] = useState<ImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [name, setFileName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function send(fd: FormData) {
    setErrorMessage(null);
    start(async () => {
      const r = await importAction(fd);
      if (r.ok && r.data) {
        setHasil(r.data);
        toast.success(r.message);
      } else if (!r.ok) {
        setHasil(null);
        setErrorMessage(r.error);
      }
    });
  }

  return (
    <div className="space-y-8">
      <form action={send} className="space-y-4">
        <label
          htmlFor="file"
          className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-card px-6 py-12 text-center transition-colors hover:border-primary/60 focus-within:border-primary"
        >
          <FileSpreadsheet className="size-8 text-muted-foreground" aria-hidden />
          <span className="font-display text-xl">{name ?? "Pilih file CSV"}</span>
          <span className="text-sm text-muted-foreground">
            Kolom: nim, nama, email, prodi, angkatan, ukt · maksimal 500 baris, 1 MB
          </span>
          <input
            ref={input}
            id="file"
            name="file"
            type="file"
            accept=".csv"
            className="sr-only"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
          />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" className="h-11" disabled={pending || !name}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {pending ? "Memproses…" : "Validasi dan impor"}
          </Button>
          <a
            href="/samples/import-students.csv"
            download
            className="inline-flex h-11 items-center gap-2 px-2 text-sm text-primary underline-offset-4 hover:underline"
          >
            <Download className="size-4" aria-hidden /> Unduh contoh file
          </a>
        </div>
      </form>

      {errorMessage && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-expired-bg p-4 text-sm text-expired">
          {errorMessage}
        </p>
      )}

      {result && (
        <section aria-live="polite" className="space-y-6">
          <dl className="grid grid-cols-3 gap-4 border-y py-6">
            {[
              ["Baris", result.total],
              ["Berhasil", result.succeeded],
              ["Gagal", result.failed.length],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="eyebrow">{k}</dt>
                <dd className="figure mt-1 text-5xl">{v}</dd>
              </div>
            ))}
          </dl>

          {result.credentials.length > 0 && (
            <div className="rounded-xl border border-unpaid/30 bg-unpaid-bg p-4 md:p-5">
              <p className="flex items-center gap-2 font-medium text-unpaid">
                <TriangleAlert className="size-4" aria-hidden /> Kata sandi sementara hanya tampil sekarang
              </p>
              <p className="mt-1 text-sm text-foreground/80">
                {result.credentials.length} akun dibuat dengan kata sandi acak. Server hanya menyimpan hash-nya;
                unduh sekarang dan bagikan ke mahasiswa lewat kanal yang aman.
              </p>
              <Button className="mt-4 h-10" onClick={() => downloadCredentials(result.credentials)}>
                <Download aria-hidden /> Unduh kredensial (CSV)
              </Button>
            </div>
          )}

          {result.failed.length > 0 && (
            <div>
              <h2 className="text-2xl">Baris yang gagal</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Perbaiki baris berikut lalu impor ulang. Baris yang berhasil tidak akan diproses dua kali.
              </p>
              <div className="mt-4 overflow-hidden rounded-xl border bg-card">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[32rem] text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50 text-left">
                        <th scope="col" className="eyebrow w-20 px-4 py-3 font-medium">Baris</th>
                        <th scope="col" className="eyebrow w-32 px-4 py-3 font-medium">NIM</th>
                        <th scope="col" className="eyebrow px-4 py-3 font-medium">Alasan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {result.failed.map((g) => (
                        <tr key={g.line}>
                          <td className="px-4 py-3 tabular-nums">{g.line}</td>
                          <td className="px-4 py-3 font-mono text-xs">{g.studentNumber || "—"}</td>
                          <td className="px-4 py-3">
                            <ul className="space-y-0.5 text-expired">
                              {g.message.map((p) => (
                                <li key={p}>{p}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
