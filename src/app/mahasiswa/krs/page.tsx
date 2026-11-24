import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { formatTime, formatDate, HARI_LABEL } from "@/lib/format";
import { getMyEnrollment, getEnrollmentAccess } from "@/server/krs";
import { DropButton } from "../client-parts";
import { LockBanner } from "../lock-banner";

export const metadata: Metadata = { title: "KRS saya" };

export default async function EnrollmentPage() {
  const { ctx } = await requireUser("mahasiswa");
  const [akses, krs] = await Promise.all([getEnrollmentAccess(ctx), getMyEnrollment(ctx)]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="rise">
        <p className="eyebrow">{akses.semester?.nama ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">KRS saya</h1>
        {akses.periode && (
          <p className="mt-3 text-sm text-muted-foreground">
            Periode KRS: {formatDate(akses.periode.mulai)} – {formatDate(akses.periode.selesai)}
          </p>
        )}
      </header>

      <LockBanner akses={akses} />

      <section
        className="rise flex items-end justify-between gap-4 border-b pb-5"
        style={{ "--i": 1 } as React.CSSProperties}
        aria-label="Total SKS"
      >
        <div>
          <p className="eyebrow">Total SKS</p>
          <p className="figure mt-3 text-7xl">{krs.totalSks}</p>
        </div>
        <p className="pb-1 text-sm text-muted-foreground tabular-nums">{krs.items.length} mata kuliah</p>
      </section>

      {krs.items.length === 0 ? (
        <div className="rise rounded-xl border border-dashed p-8 text-center" style={{ "--i": 2 } as React.CSSProperties}>
          <p className="font-display text-xl">KRS Anda masih kosong</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {akses.terbuka ? "Pilih kelas untuk mulai mengisi KRS." : "KRS dapat diisi setelah akses terbuka."}
          </p>
          {akses.terbuka && (
            <Link href="/mahasiswa/kelas" className={buttonVariants({ className: "mt-5 h-10" })}>
              Pilih kelas
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {krs.items.map((i, n) => (
            <li
              key={i.kelasId}
              className="rise flex items-center gap-4 p-4 md:p-5"
              style={{ "--i": Math.min(n + 2, 8) } as React.CSSProperties}
            >
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-muted-foreground">{i.kode}</p>
                <p className="mt-0.5 font-medium leading-snug">{i.mataKuliah}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {HARI_LABEL[i.hari] ?? i.hari} · {formatTime(i.jamMulai)}–{formatTime(i.jamSelesai)}
                </p>
              </div>
              <p className="shrink-0 text-right">
                <span className="figure text-2xl">{i.sks}</span>
                <span className="eyebrow ml-1">SKS</span>
              </p>
              <DropButton kelasId={i.kelasId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
