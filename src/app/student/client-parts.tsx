"use client";

import { Check, Loader2, Lock, X } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { enrollInClassAction, dropClassAction, payTuition } from "./actions";

export function PayButton({ invoiceId, isRetry }: { invoiceId: string; isRetry?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="lg"
      className="h-12 w-full text-base"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await payTuition(invoiceId);
          if (r && !r.ok) toast.error(r.error);
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending ? "Mengalihkan…" : isRetry ? "Buat pembayaran baru" : "Bayar sekarang"}
    </Button>
  );
}

export type ClassItem = {
  id: string;
  code: string;
  courseName: string;
  credits: number;
  quota: number;
  enrolledCount: number;
  remaining: number;
  enrolled: boolean;
  weekday: string;
  timeRange: string;
};

function Meter({ enrolledCount, quota }: { enrolledCount: number; quota: number }) {
  const pct = quota === 0 ? 100 : Math.min(100, (enrolledCount / quota) * 100);
  const remaining = quota - enrolledCount;
  return (
    <div>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={quota}
        aria-valuenow={enrolledCount}
        aria-label={`Terisi ${enrolledCount} dari ${quota}`}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full origin-left rounded-full bg-primary transition-transform duration-500 [transition-timing-function:var(--ease-out)]",
            remaining === 0 ? "bg-expired" : remaining <= 3 && "bg-unpaid",
          )}
          style={{ transform: `scaleX(${pct / 100})`, width: "100%" }}
        />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
        {remaining === 0 ? "Kuota penuh" : `Sisa ${remaining} dari ${quota} kursi`}
      </p>
    </div>
  );
}

export function ClassCard({
  classItem,
  locked,
  index,
}: {
  classItem: ClassItem;
  locked: boolean;
  index: number;
}) {
  const [pending, start] = useTransition();

  function run(fn: typeof enrollInClassAction) {
    start(async () => {
      const r = await fn(classItem.id);
      if (r.ok) toast.success(r.message);
      else toast.error(r.error);
    });
  }

  return (
    <li
      className="rise rounded-xl border bg-card p-4 md:p-5"
      style={{ "--i": Math.min(index, 8) } as React.CSSProperties}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">{classItem.code}</p>
          <h3 className="mt-1 text-lg leading-snug">{classItem.courseName}</h3>
        </div>
        <p className="shrink-0 text-right">
          <span className="figure text-3xl">{classItem.credits}</span>
          <span className="eyebrow ml-1">SKS</span>
        </p>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {classItem.weekday} · {classItem.timeRange}
      </p>

      <div className="mt-4 flex items-end gap-4">
        <div className="flex-1">
          <Meter enrolledCount={classItem.enrolledCount} quota={classItem.quota} />
        </div>
        {classItem.enrolled ? (
          <Button
            variant="outline"
            className="h-10 min-w-28"
            disabled={pending || locked}
            onClick={() => run(dropClassAction)}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
            Batalkan
          </Button>
        ) : locked ? (
          <Button variant="secondary" className="h-10 min-w-28" disabled>
            <Lock aria-hidden />
            Terkunci
          </Button>
        ) : classItem.remaining <= 0 ? (
          <Button variant="secondary" className="h-10 min-w-28" disabled>
            Penuh
          </Button>
        ) : (
          <Button className="h-10 min-w-28" disabled={pending} onClick={() => run(enrollInClassAction)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
            Ambil
          </Button>
        )}
      </div>
      {classItem.enrolled && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-paid">
          <Check className="size-3.5" aria-hidden /> Ada di KRS Anda
        </p>
      )}
    </li>
  );
}

export function DropButton({ classId, disabled }: { classId: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-destructive"
      disabled={pending || disabled}
      onClick={() =>
        start(async () => {
          const r = await dropClassAction(classId);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
      Batalkan
    </Button>
  );
}
