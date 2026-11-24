import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const CONFIG = {
  paid: { label: "Lunas", cls: "bg-paid-bg text-paid", Icon: CheckCircle2 },
  unpaid: { label: "Belum bayar", cls: "bg-unpaid-bg text-unpaid", Icon: Clock3 },
  expired: { label: "Kedaluwarsa", cls: "bg-expired-bg text-expired", Icon: XCircle },
} as const;

export type InvoiceStatus = keyof typeof CONFIG;

/** Status is not distinguished by colour alone: icon + text so it reads without colour. */
export function StatusBadge({ status, className }: { status: InvoiceStatus; className?: string }) {
  const { label, cls, Icon } = CONFIG[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        cls,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}
