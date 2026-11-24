import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { formatTime, HARI_LABEL } from "@/lib/format";
import { listClassesForAdmin, listSemesters } from "@/server/akademik";
import { DeleteClassButton, ClassFormDialog } from "./kelas-form";

export const metadata: Metadata = { title: "Kelola kelas" };

export default async function AcademicPage() {
  const { ctx } = await requireUser("admin_akademik");
  const [kelas, semesters] = await Promise.all([listClassesForAdmin(ctx), listSemesters(ctx)]);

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
              {kelas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-muted-foreground">
                    Belum ada kelas. Tambahkan kelas pertama.
                  </td>
                </tr>
              ) : (
                kelas.map((k) => (
                  <tr key={k.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <p className="font-medium">{k.mataKuliah}</p>
                      <p className="font-mono text-xs text-muted-foreground">{k.kode}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{k.semester}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {HARI_LABEL[k.hari]} · {formatTime(k.jamMulai)}–{formatTime(k.jamSelesai)}
                    </td>
                    <td className="px-4 py-3 tabular-nums">{k.sks}</td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className={k.terisi >= k.kuota ? "font-medium text-expired" : ""}>
                        {k.terisi} / {k.kuota}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <ClassFormDialog semesters={semesters} kelas={k} />
                        <DeleteClassButton id={k.id} kode={k.kode} terisi={k.terisi} />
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
