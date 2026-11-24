import { ArrowRight, Check, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { formatRupiah, formatTanggal, formatTanggalJam } from "@/lib/format";
import { statusAksesKrs } from "@/server/krs";
import { tagihanSaya } from "@/server/tagihan";
import { PayButton } from "./client-parts";

export const metadata: Metadata = { title: "Tagihan UKT" };

export default async function TagihanPage() {
  const { user, ctx } = await requireUser("mahasiswa");
  const [tagihan, akses] = await Promise.all([tagihanSaya(ctx), statusAksesKrs(ctx)]);
  const namaDepan = user.nama.split(" ")[0];

  return (
    <div className="mx-auto max-w-xl space-y-8 md:space-y-10">
      <header className="rise">
        <p className="eyebrow">{tagihan?.semester ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Halo, {namaDepan}.</h1>
      </header>

      {!tagihan ? (
        <div className="rise rounded-xl border border-dashed p-8 text-center" style={{ "--i": 1 } as React.CSSProperties}>
          <p className="font-display text-xl">Tagihan belum diterbitkan</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Bagian keuangan kampus belum membuat tagihan UKT untuk semester ini.
          </p>
        </div>
      ) : (
        <div className="rise ticket" style={{ "--i": 1 } as React.CSSProperties}>
          <section className="ticket-top rounded-t-xl bg-card p-5 pb-7 md:p-7 md:pb-9">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow">Tagihan UKT</p>
              <StatusBadge status={tagihan.status} />
            </div>
            <p className="figure mt-6 text-[clamp(2.75rem,13vw,4.5rem)]">{formatRupiah(tagihan.jumlah)}</p>
            <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="eyebrow">Nomor</dt>
                <dd className="mt-1 font-mono text-[0.8rem]">{tagihan.nomor}</dd>
              </div>
              <div>
                <dt className="eyebrow">{tagihan.status === "lunas" ? "Dibayar" : "Jatuh tempo"}</dt>
                <dd className="mt-1">
                  {tagihan.status === "lunas" && tagihan.dibayarPada
                    ? formatTanggalJam(tagihan.dibayarPada)
                    : formatTanggal(tagihan.jatuhTempo)}
                </dd>
              </div>
            </dl>
          </section>

          <div aria-hidden className="relative h-0">
            {/* z-10: bagian bawah tiket (mask) membuat stacking context dan menimpa garis tanpa ini */}
            <div className="absolute inset-x-6 -top-px z-10 border-t-2 border-dashed border-foreground/25" />
          </div>

          <section className="ticket-bottom rounded-b-xl bg-card p-5 pt-7 md:p-7 md:pt-9">
            {tagihan.status === "lunas" ? (
              <div className="space-y-4">
                <p className="flex items-center gap-2 text-sm font-medium text-lunas">
                  <Check className="size-4" aria-hidden /> Pembayaran diterima. KRS dapat dibuka.
                </p>
                <Link href="/mahasiswa/kelas" className={buttonVariants({ size: "lg", className: "h-12 w-full text-base" })}>
                  Pilih kelas <ArrowRight aria-hidden />
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <PayButton tagihanId={tagihan.id} ulang={tagihan.status === "kedaluwarsa"} />
                <p className="text-center text-xs text-muted-foreground">
                  {tagihan.status === "kedaluwarsa"
                    ? "Tagihan kedaluwarsa. Jika Anda sudah membayar, status akan diperbarui otomatis."
                    : "Anda akan diarahkan ke halaman pembayaran gateway."}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      <ol className="rise space-y-0" style={{ "--i": 3 } as React.CSSProperties} aria-label="Langkah berikutnya">
        <Langkah n={1} judul="Bayar UKT" selesai={akses.tagihan?.status === "lunas"} aktif={akses.tagihan?.status !== "lunas"} />
        <Langkah
          n={2}
          judul="Pilih kelas"
          terkunci={!akses.terbuka}
          aktif={akses.terbuka}
          keterangan={akses.terbuka ? undefined : akses.pesan}
        />
        <Langkah n={3} judul="Periksa KRS dan total SKS" terkunci={!akses.terbuka} last />
      </ol>
    </div>
  );
}

function Langkah({
  n,
  judul,
  selesai,
  aktif,
  terkunci,
  keterangan,
  last,
}: {
  n: number;
  judul: string;
  selesai?: boolean;
  aktif?: boolean;
  terkunci?: boolean;
  keterangan?: string;
  last?: boolean;
}) {
  return (
    <li className="grid grid-cols-[2rem_1fr] gap-x-4">
      <div className="flex flex-col items-center">
        <span
          className={
            "grid size-8 place-items-center rounded-full border text-xs font-medium tabular-nums " +
            (selesai
              ? "border-lunas bg-lunas-bg text-lunas"
              : aktif
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-muted text-muted-foreground")
          }
        >
          {selesai ? <Check className="size-4" aria-hidden /> : terkunci ? <Lock className="size-3.5" aria-hidden /> : n}
        </span>
        {!last && <span className="my-1 w-px flex-1 bg-border" />}
      </div>
      <div className={last ? "pb-0" : "pb-6"}>
        <p className={"pt-1 text-sm font-medium " + (terkunci ? "text-muted-foreground" : "")}>{judul}</p>
        {keterangan && <p className="mt-1 text-sm text-muted-foreground">{keterangan}</p>}
      </div>
    </li>
  );
}
