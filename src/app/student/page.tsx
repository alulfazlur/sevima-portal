import { ArrowRight, Check, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";
import { getEnrollmentAccess } from "@/server/enrollment";
import { getMyInvoice } from "@/server/invoices";
import { PayButton } from "./client-parts";

export const metadata: Metadata = { title: "Tagihan UKT" };

export default async function InvoicePage() {
  const { user, ctx } = await requireUser("student");
  const [invoice, access] = await Promise.all([getMyInvoice(ctx), getEnrollmentAccess(ctx)]);
  const firstName = user.name.split(" ")[0];

  return (
    <div className="mx-auto max-w-xl space-y-8 md:space-y-10">
      <header className="rise">
        <p className="eyebrow">{invoice?.semester ?? "Semester berjalan"}</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Halo, {firstName}.</h1>
      </header>

      {!invoice ? (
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
              <StatusBadge status={invoice.status} />
            </div>
            <p className="figure mt-6 text-[clamp(2.75rem,13vw,4.5rem)]">{formatCurrency(invoice.amount)}</p>
            <dl className="mt-6 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="eyebrow">Nomor</dt>
                <dd className="mt-1 font-mono text-[0.8rem]">{invoice.number}</dd>
              </div>
              <div>
                <dt className="eyebrow">{invoice.status === "paid" ? "Dibayar" : "Jatuh tempo"}</dt>
                <dd className="mt-1">
                  {invoice.status === "paid" && invoice.paidAt
                    ? formatDateTime(invoice.paidAt)
                    : formatDate(invoice.dueAt)}
                </dd>
              </div>
            </dl>
          </section>

          <div aria-hidden className="relative h-0">
            {/* z-10: the bottom part of the ticket (mask) creates a stacking context and would cover the line without this */}
            <div className="absolute inset-x-6 -top-px z-10 border-t-2 border-dashed border-foreground/25" />
          </div>

          <section className="ticket-bottom rounded-b-xl bg-card p-5 pt-7 md:p-7 md:pt-9">
            {invoice.status === "paid" ? (
              <div className="space-y-4">
                <p className="flex items-center gap-2 text-sm font-medium text-paid">
                  <Check className="size-4" aria-hidden /> Pembayaran diterima. KRS dapat dibuka.
                </p>
                <Link href="/student/classes" className={buttonVariants({ size: "lg", className: "h-12 w-full text-base" })}>
                  Pilih kelas <ArrowRight aria-hidden />
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <PayButton invoiceId={invoice.id} isRetry={invoice.status === "expired"} />
                <p className="text-center text-xs text-muted-foreground">
                  {invoice.status === "expired"
                    ? "Tagihan kedaluwarsa. Jika Anda sudah membayar, status akan diperbarui otomatis."
                    : "Anda akan diarahkan ke halaman pembayaran gateway."}
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      <ol className="rise space-y-0" style={{ "--i": 3 } as React.CSSProperties} aria-label="Langkah berikutnya">
        <Step n={1} title="Bayar UKT" endsAt={access.invoice?.status === "paid"} active={access.invoice?.status !== "paid"} />
        <Step
          n={2}
          title="Pilih kelas"
          locked={!access.open}
          active={access.open}
          description={access.open ? undefined : access.message}
        />
        <Step n={3} title="Periksa KRS dan total SKS" locked={!access.open} last />
      </ol>
    </div>
  );
}

function Step({
  n,
  title,
  endsAt,
  active,
  locked,
  description,
  last,
}: {
  n: number;
  title: string;
  endsAt?: boolean;
  active?: boolean;
  locked?: boolean;
  description?: string;
  last?: boolean;
}) {
  return (
    <li className="grid grid-cols-[2rem_1fr] gap-x-4">
      <div className="flex flex-col items-center">
        <span
          className={
            "grid size-8 place-items-center rounded-full border text-xs font-medium tabular-nums " +
            (endsAt
              ? "border-paid bg-paid-bg text-paid"
              : active
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-muted text-muted-foreground")
          }
        >
          {endsAt ? <Check className="size-4" aria-hidden /> : locked ? <Lock className="size-3.5" aria-hidden /> : n}
        </span>
        {!last && <span className="my-1 w-px flex-1 bg-border" />}
      </div>
      <div className={last ? "pb-0" : "pb-6"}>
        <p className={"pt-1 text-sm font-medium " + (locked ? "text-muted-foreground" : "")}>{title}</p>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
    </li>
  );
}
