import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { formatTime, WEEKDAY_LABEL } from "@/lib/format";
import { listClassesForAdmin, listSemesters } from "@/server/academic";
import { DeleteClassButton, ClassFormDialog } from "./class-form";

export const metadata: Metadata = { title: "Kelola kelas" };

export default async function AcademicPage() {
  const { ctx } = await requireUser("academic_admin");
  const [classes, semesters] = await Promise.all([listClassesForAdmin(ctx), listSemesters(ctx)]);

  return (
    <div className="space-y-8">
      <header className="rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Admin akademik</p>
          <h1 className="mt-2 text-4xl md:text-5xl">Kelola kelas</h1>
        </div>
        <ClassFormDialog semesters={semesters} />
      </header>

      <div className="rise overflow-hidden rounded-xl border bg-card" style={{ "--i": 1 } as React.CSSProperties}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                {["Kelas", "Semester", "Jadwal", "SKS", "Peserta", ""].map((h, i) => (
                  <th key={i} scope="col" className="eyebrow px-4 py-3 font-medium">
                    {h || <span className="sr-only">Aksi</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {classes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-muted-foreground">
                    Belum ada kelas. Tambahkan kelas pertama.
                  </td>
                </tr>
              ) : (
                classes.map((k) => (
                  <tr key={k.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <p className="font-medium">{k.courseName}</p>
                      <p className="font-mono text-xs text-muted-foreground">{k.code}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{k.semester}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {WEEKDAY_LABEL[k.weekday]} · {formatTime(k.startTime)}–{formatTime(k.endTime)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{k.credits}</td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={k.enrolledCount >= k.quota ? "font-medium text-expired" : ""}>
                        {k.enrolledCount} / {k.quota}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <ClassFormDialog semesters={semesters} classItem={k} />
                        <DeleteClassButton id={k.id} code={k.code} enrolledCount={k.enrolledCount} />
                      </div>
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
