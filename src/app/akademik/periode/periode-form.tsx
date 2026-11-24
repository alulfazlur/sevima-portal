"use client";

import { Loader2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { simpanPeriodeAction } from "../actions";

export function PeriodeForm({
  semesterId,
  mulai,
  selesai,
}: {
  semesterId: string;
  /** "YYYY-MM-DDTHH:mm" dalam WIB, atau kosong bila belum ada periode. */
  mulai?: string;
  selesai?: string;
}) {
  const [pending, start] = useTransition();

  return (
    <form
      action={(fd) =>
        start(async () => {
          const r = await simpanPeriodeAction(fd);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
        })
      }
      className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
    >
      <input type="hidden" name="semesterId" value={semesterId} />
      <div className="grid gap-2">
        <Label htmlFor={`mulai-${semesterId}`}>Mulai (WIB)</Label>
        <Input id={`mulai-${semesterId}`} name="mulai" type="datetime-local" defaultValue={mulai} required className="h-10" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`selesai-${semesterId}`}>Selesai (WIB)</Label>
        <Input id={`selesai-${semesterId}`} name="selesai" type="datetime-local" defaultValue={selesai} required className="h-10" />
      </div>
      <Button type="submit" className="h-10" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Simpan
      </Button>
    </form>
  );
}
