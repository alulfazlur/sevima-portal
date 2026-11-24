import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const CONFIG = {
  lunas: { label: "Lunas", cls: "bg-lunas-bg text-lunas", Icon: CheckCircle2 },
  belum_bayar: { label: "Belum bayar", cls: "bg-belum-bg text-belum", Icon: Clock3 },
  kedaluwarsa: { label: "Kedaluwarsa", cls: "bg-expired-bg text-expired", Icon: XCircle },
} as const;

export type StatusTagihan = keyof typeof CONFIG;

/** Status tidak hanya dibedakan warna: ikon + teks agar terbaca tanpa warna. */
export function StatusBadge({ status, className }: { status: StatusTagihan; className?: string }) {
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
