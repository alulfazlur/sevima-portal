import { Lock } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { StatusAkses } from "@/server/krs";

/** Alasan terkunci yang SAMA dengan yang ditegakkan server (checkEnrollmentAccess). */
export function LockBanner({ akses }: { akses: StatusAkses }) {
  if (akses.terbuka) return null;
  const urusanUkt =
    akses.alasan === "belum_bayar" ||
    akses.alasan === "kedaluwarsa" ||
    akses.alasan === "belum_ada_tagihan";

  return (
    <section
      role="status"
      className="rise flex flex-col gap-4 rounded-xl border border-belum/30 bg-belum-bg p-4 sm:flex-row sm:items-center md:p-5"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-background text-belum">
        <Lock className="size-5" aria-hidden />
      </span>
      <div className="flex-1">
        <p className="font-display text-lg leading-tight text-belum">KRS masih terkunci</p>
        <p className="mt-1 text-sm text-foreground/80">{akses.pesan}</p>
      </div>
      {urusanUkt && (
        <Link href="/mahasiswa" className={buttonVariants({ className: "h-10" })}>
          Ke tagihan UKT
        </Link>
      )}
    </section>
  );
}
