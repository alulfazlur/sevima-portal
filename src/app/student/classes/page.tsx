import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { formatTime, WEEKDAY_LABEL } from "@/lib/format";
import { listClassesForStudent, getEnrollmentAccess } from "@/server/enrollment";
import { ClassCard } from "../client-parts";
import { LockBanner } from "../lock-banner";

export const metadata: Metadata = { title: "Daftar kelas" };

export default async function ClassesPage() {
  const { ctx } = await requireUser("student");
  const [access, classes] = await Promise.all([getEnrollmentAccess(ctx), listClassesForStudent(ctx)]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="rise">
        <p className="eyebrow">{access.semester?.name ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Pilih kelas</h1>
        {access.open && access.period && (
          <p className="mt-3 text-sm text-muted-foreground">
            Sisa kuota diperbarui langsung. Kelas yang penuh tidak bisa diambil.
          </p>
        )}
      </header>

      <LockBanner access={access} />

      {classes.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada kelas untuk semester ini.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 md:gap-4">
          {classes.map((k, i) => (
            <ClassCard
              key={k.id}
              index={i}
              locked={!access.open}
              classItem={{
                id: k.id,
                code: k.code,
                courseName: k.courseName,
                credits: k.credits,
                quota: k.quota,
                enrolledCount: k.enrolledCount,
                remaining: k.remaining,
                enrolled: k.enrolled,
                weekday: WEEKDAY_LABEL[k.weekday] ?? k.weekday,
                timeRange: `${formatTime(k.startTime)}–${formatTime(k.endTime)}`,
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
