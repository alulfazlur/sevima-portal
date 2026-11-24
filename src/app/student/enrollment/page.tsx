import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { formatTime, formatDate, WEEKDAY_LABEL } from "@/lib/format";
import { getMyEnrollment, getEnrollmentAccess } from "@/server/enrollment";
import { DropButton } from "../client-parts";
import { LockBanner } from "../lock-banner";

export const metadata: Metadata = { title: "KRS saya" };

export default async function EnrollmentPage() {
  const { ctx } = await requireUser("student");
  const [access, enrollment] = await Promise.all([getEnrollmentAccess(ctx), getMyEnrollment(ctx)]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header className="rise">
        <p className="eyebrow">{access.semester?.name ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">KRS saya</h1>
        {access.period && (
          <p className="mt-3 text-sm text-muted-foreground">
            Periode KRS: {formatDate(access.period.startsAt)} – {formatDate(access.period.endsAt)}
          </p>
        )}
      </header>

      <LockBanner access={access} />

      <section
        className="rise flex items-end justify-between gap-4 border-b pb-5"
        style={{ "--i": 1 } as React.CSSProperties}
        aria-label="Total SKS"
      >
        <div>
          <p className="eyebrow">Total SKS</p>
          <p className="figure mt-3 text-7xl">{enrollment.totalCredits}</p>
        </div>
        <p className="pb-1 text-sm text-muted-foreground tabular-nums">{enrollment.items.length} mata kuliah</p>
      </section>

      {enrollment.items.length === 0 ? (
        <div className="rise rounded-xl border border-dashed p-8 text-center" style={{ "--i": 2 } as React.CSSProperties}>
          <p className="font-display text-xl">KRS Anda masih kosong</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {access.open ? "Pilih kelas untuk mulai mengisi KRS." : "KRS dapat diisi setelah akses terbuka."}
          </p>
          {access.open && (
            <Link href="/student/classes" className={buttonVariants({ className: "mt-5 h-10" })}>
              Pilih kelas
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {enrollment.items.map((i, n) => (
            <li
              key={i.classId}
              className="rise flex items-center gap-4 p-4 md:p-5"
              style={{ "--i": Math.min(n + 2, 8) } as React.CSSProperties}
            >
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-muted-foreground">{i.code}</p>
                <p className="mt-0.5 font-medium leading-snug">{i.courseName}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {WEEKDAY_LABEL[i.weekday] ?? i.weekday} · {formatTime(i.startTime)}–{formatTime(i.endTime)}
                </p>
              </div>
              <p className="shrink-0 text-right">
                <span className="figure text-2xl">{i.credits}</span>
                <span className="eyebrow ml-1">SKS</span>
              </p>
              <DropButton classId={i.classId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
