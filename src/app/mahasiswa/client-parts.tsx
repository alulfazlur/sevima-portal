"use client";

import { Check, Loader2, Lock, X } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { enrollInClassAction, dropClassAction, payTuition } from "./actions";

export function PayButton({ tagihanId, ulang }: { tagihanId: string; ulang?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="lg"
      className="h-12 w-full text-base"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await payTuition(tagihanId);
          if (r && !r.ok) toast.error(r.error);
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending ? "Mengalihkan…" : ulang ? "Buat pembayaran baru" : "Bayar sekarang"}
    </Button>
  );
}

export type KelasItem = {
  id: string;
  kode: string;
  mataKuliah: string;
  sks: number;
  kuota: number;
  terisi: number;
  sisa: number;
  diambil: boolean;
  hari: string;
  jam: string;
};

function Meter({ terisi, kuota }: { terisi: number; kuota: number }) {
  const pct = kuota === 0 ? 100 : Math.min(100, (terisi / kuota) * 100);
  const sisa = kuota - terisi;
  return (
    <div>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={kuota}
        aria-valuenow={terisi}
        aria-label={`Terisi ${terisi} dari ${kuota}`}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full origin-left rounded-full bg-primary transition-transform duration-500 [transition-timing-function:var(--ease-out)]",
            sisa === 0 ? "bg-expired" : sisa <= 3 && "bg-belum",
          )}
          style={{ transform: `scaleX(${pct / 100})`, width: "100%" }}
        />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
        {sisa === 0 ? "Kuota penuh" : `Sisa ${sisa} dari ${kuota} kursi`}
      </p>
    </div>
  );
}

export function ClassCard({
  kelas,
  terkunci,
  index,
}: {
  kelas: KelasItem;
  terkunci: boolean;
  index: number;
}) {
  const [pending, start] = useTransition();

  function jalankan(fn: typeof enrollInClassAction) {
    start(async () => {
      const r = await fn(kelas.id);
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
          <p className="font-mono text-xs text-muted-foreground">{kelas.kode}</p>
          <h3 className="mt-1 text-lg leading-snug">{kelas.mataKuliah}</h3>
        </div>
        <p className="shrink-0 text-right">
          <span className="figure text-3xl">{kelas.sks}</span>
          <span className="eyebrow ml-1">SKS</span>
        </p>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {kelas.hari} · {kelas.jam}
      </p>

      <div className="mt-4 flex items-end gap-4">
        <div className="flex-1">
          <Meter terisi={kelas.terisi} kuota={kelas.kuota} />
        </div>
        {kelas.diambil ? (
          <Button
            variant="outline"
            className="h-10 min-w-28"
            disabled={pending || terkunci}
            onClick={() => jalankan(dropClassAction)}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
            Batalkan
          </Button>
        ) : terkunci ? (
          <Button variant="secondary" className="h-10 min-w-28" disabled>
            <Lock aria-hidden />
            Terkunci
          </Button>
        ) : kelas.sisa <= 0 ? (
          <Button variant="secondary" className="h-10 min-w-28" disabled>
            Penuh
          </Button>
        ) : (
          <Button className="h-10 min-w-28" disabled={pending} onClick={() => jalankan(enrollInClassAction)}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
            Ambil
          </Button>
        )}
      </div>
      {kelas.diambil && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-lunas">
          <Check className="size-3.5" aria-hidden /> Ada di KRS Anda
        </p>
      )}
    </li>
  );
}

export function DropButton({ kelasId, disabled }: { kelasId: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-destructive"
      disabled={pending || disabled}
      onClick={() =>
        start(async () => {
          const r = await dropClassAction(kelasId);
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
