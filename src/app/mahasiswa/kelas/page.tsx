import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { formatTime, HARI_LABEL } from "@/lib/format";
import { listClassesForStudent, getEnrollmentAccess } from "@/server/krs";
import { ClassCard } from "../client-parts";
import { LockBanner } from "../lock-banner";

export const metadata: Metadata = { title: "Daftar kelas" };

export default async function ClassesPage() {
  const { ctx } = await requireUser("mahasiswa");
  const [akses, daftar] = await Promise.all([getEnrollmentAccess(ctx), listClassesForStudent(ctx)]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="rise">
        <p className="eyebrow">{akses.semester?.nama ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Pilih kelas</h1>
        {akses.terbuka && akses.periode && (
          <p className="mt-3 text-sm text-muted-foreground">
            Sisa kuota diperbarui langsung. Kelas yang penuh tidak bisa diambil.
          </p>
        )}
      </header>

      <LockBanner akses={akses} />

      {daftar.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada kelas untuk semester ini.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 md:gap-4">
          {daftar.map((k, i) => (
            <ClassCard
              key={k.id}
              index={i}
              terkunci={!akses.terbuka}
              kelas={{
                id: k.id,
                kode: k.kode,
                mataKuliah: k.mataKuliah,
                sks: k.sks,
                kuota: k.kuota,
                terisi: k.terisi,
                sisa: k.sisa,
                diambil: k.diambil,
                hari: HARI_LABEL[k.hari] ?? k.hari,
                jam: `${formatTime(k.jamMulai)}–${formatTime(k.jamSelesai)}`,
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
