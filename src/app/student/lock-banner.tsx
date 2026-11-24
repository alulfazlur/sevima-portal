import { Lock } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { AccessStatus } from "@/server/enrollment";

/** Alasan terkunci yang SAMA dengan yang ditegakkan server (checkEnrollmentAccess). */
export function LockBanner({ access }: { access: AccessStatus }) {
  if (access.open) return null;
  const isTuitionIssue =
    access.reason === "unpaid" ||
    access.reason === "expired" ||
    access.reason === "no_invoice";

  return (
    <section
      role="status"
      className="rise flex flex-col gap-4 rounded-xl border border-unpaid/30 bg-unpaid-bg p-4 sm:flex-row sm:items-center md:p-5"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-background text-unpaid">
        <Lock className="size-5" aria-hidden />
      </span>
      <div className="flex-1">
        <p className="font-display text-lg leading-tight text-unpaid">KRS masih terkunci</p>
        <p className="mt-1 text-sm text-foreground/80">{access.message}</p>
      </div>
      {isTuitionIssue && (
        <Link href="/student" className={buttonVariants({ className: "h-10" })}>
          Ke tagihan UKT
        </Link>
      )}
    </section>
  );
}
