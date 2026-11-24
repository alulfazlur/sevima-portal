import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { StatusBadge } from "@/components/status-badge";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth";
import { formatCurrency, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listInstitutionInvoices, getInvoiceSummary, type InvoiceStatus } from "@/server/invoices";

export const metadata: Metadata = { title: "Tagihan UKT" };

const statusSchema = z.enum(["unpaid", "paid", "expired"]);

const FILTER: { value: InvoiceStatus | undefined; label: string }[] = [
  { value: undefined, label: "Semua" },
  { value: "unpaid", label: "Belum bayar" },
  { value: "paid", label: "Lunas" },
  { value: "expired", label: "Kedaluwarsa" },
];

function href(p: { status?: string; q?: string; page?: number }) {
  const sp = new URLSearchParams();
  if (p.status) sp.set("status", p.status);
  if (p.q) sp.set("q", p.q);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  const s = sp.toString();
  return s ? `/finance?${s}` : "/finance";
}

export default async function FinancePage(props: PageProps<"/finance">) {
  const { ctx } = await requireUser("finance_admin");
  const sp = await props.searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  const status = statusSchema.safeParse(one(sp.status)).data;
  const q = one(sp.q)?.slice(0, 80);
  const page = Math.max(1, Number.parseInt(one(sp.page) ?? "1", 10) || 1);

  const [data, summary] = await Promise.all([
    listInstitutionInvoices(ctx, { status, q, page }),
    getInvoiceSummary(ctx),
  ]);
  const all = summary.unpaid + summary.paid + summary.expired;
  const amount = (v: InvoiceStatus | undefined) => (v ? summary[v] : all);
  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-8">
      <header className="rise flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Admin keuangan</p>
          <h1 className="mt-2 text-4xl md:text-5xl">Tagihan UKT</h1>
        </div>
        <dl className="flex gap-8">
          {(["paid", "unpaid", "expired"] as const).map((s) => (
            <div key={s}>
              <dt className="eyebrow">{s === "paid" ? "Lunas" : s === "unpaid" ? "Belum bayar" : "Kedaluwarsa"}</dt>
              <dd className="figure mt-1 text-4xl">{summary[s]}</dd>
            </div>
          ))}
        </dl>
      </header>

      <div className="rise flex flex-wrap items-center justify-between gap-3" style={{ "--i": 1 } as React.CSSProperties}>
        <nav aria-label="Filter status" className="flex flex-wrap gap-1.5">
          {FILTER.map((f) => {
            const active = f.value === status;
            return (
              <Link
                key={f.label}
                href={href({ status: f.value, q })}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                  active ? "border-primary bg-primary text-primary-foreground" : "hover:border-foreground/40",
                )}
              >
                {f.label}
                <span className={cn("text-xs tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>
                  {amount(f.value)}
                </span>
              </Link>
            );
          })}
        </nav>

        <form action="/finance" className="relative w-full sm:w-72" role="search">
          {status && <input type="hidden" name="status" value={status} />}
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            name="q"
            defaultValue={q}
            placeholder="Cari nama, NIM, atau nomor tagihan"
            aria-label="Cari tagihan"
            className="h-10 pl-9"
          />
        </form>
      </div>

      <div className="rise overflow-hidden rounded-xl border bg-card" style={{ "--i": 2 } as React.CSSProperties}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                {["Nomor", "Mahasiswa", "Semester", "Jumlah", "Jatuh tempo", "Status"].map((h, i) => (
                  <th key={h} scope="col" className={cn("eyebrow px-4 py-3 font-medium", i === 3 && "text-right")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-muted-foreground">
                    Tidak ada tagihan yang cocok dengan filter ini.
                  </td>
                </tr>
              ) : (
                data.rows.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-muted/40">
                    <td className="px-4 py-3 font-mono text-[0.8rem]">{r.number}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{r.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{r.studentNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{r.semester}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(r.amount)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(r.dueAt)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
          <p className="tabular-nums">
            {data.total} tagihan · halaman {Math.min(page, totalPages)} dari {totalPages}
          </p>
          <div className="flex gap-1">
            <PageLink disabled={page <= 1} to={href({ status, q, page: page - 1 })} label="Sebelumnya">
              <ChevronLeft className="size-4" aria-hidden />
            </PageLink>
            <PageLink disabled={page >= totalPages} to={href({ status, q, page: page + 1 })} label="Berikutnya">
              <ChevronRight className="size-4" aria-hidden />
            </PageLink>
          </div>
        </div>
      </div>
    </div>
  );
}

function PageLink({
  disabled,
  to,
  label,
  children,
}: {
  disabled: boolean;
  to: string;
  label: string;
  children: React.ReactNode;
}) {
  const cls = "inline-flex size-8 items-center justify-center rounded-md border";
  return disabled ? (
    <span aria-label={label} aria-disabled className={cn(cls, "opacity-40")}>
      {children}
    </span>
  ) : (
    <Link href={to} aria-label={label} className={cn(cls, "hover:bg-muted")}>
      {children}
    </Link>
  );
}
