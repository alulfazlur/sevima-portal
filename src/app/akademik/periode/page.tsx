import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { daftarPeriode, daftarSemester } from "@/server/akademik";
import { PeriodeForm } from "./periode-form";

export const metadata: Metadata = { title: "Periode KRS" };

/** Date -> "YYYY-MM-DDTHH:mm" di zona WIB, untuk <input type="datetime-local">. */
const keWib = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).slice(0, 16).replace(" ", "T");

export default async function PeriodePage() {
  const { ctx } = await requireUser("admin_akademik");
  const [semesters, periode] = await Promise.all([daftarSemester(ctx), daftarPeriode(ctx)]);
  const bySemester = new Map(periode.map((p) => [p.semesterId, p]));

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="rise">
        <p className="eyebrow">Admin akademik</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Periode KRS</h1>
        <p className="mt-3 max-w-prose text-sm text-muted-foreground">
          Mahasiswa hanya dapat mengambil dan membatalkan kelas selama periode terbuka dan UKT-nya lunas.
          Satu periode per semester.
        </p>
      </header>

      <ul className="space-y-4">
        {semesters.map((s, i) => {
          const p = bySemester.get(s.id);
          return (
            <li
              key={s.id}
              className="rise rounded-xl border bg-card p-5"
              style={{ "--i": i + 1 } as React.CSSProperties}
            >
              <div className="mb-5 flex items-baseline justify-between gap-3">
                <h2 className="text-2xl">{s.nama}</h2>
                <p className="eyebrow">
                  {s.isBerjalan ? "Semester berjalan" : "Bukan semester berjalan"}
                  {!p && " · belum ada periode"}
                </p>
              </div>
              <PeriodeForm
                semesterId={s.id}
                mulai={p ? keWib(p.mulai) : undefined}
                selesai={p ? keWib(p.selesai) : undefined}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
