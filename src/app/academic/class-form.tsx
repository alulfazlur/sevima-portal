"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteClassAction, saveClassAction } from "./actions";

export type ClassRow = {
  id: string;
  code: string;
  courseName: string;
  credits: number;
  quota: number;
  enrolledCount: number;
  weekday: string;
  startTime: string;
  endTime: string;
  semesterId: string;
};

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

export function ClassFormDialog({
  semesters,
  classItem,
}: {
  semesters: { id: string; name: string; isCurrent: boolean }[];
  classItem?: ClassRow;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function submit(formData: FormData) {
    start(async () => {
      const r = await saveClassAction(classItem?.id ?? null, formData);
      if (r.ok) {
        toast.success(r.message);
        setOpen(false);
      } else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          classItem ? (
            <Button variant="ghost" size="icon" aria-label={`Ubah ${classItem.code}`} />
          ) : (
            <Button className="h-10" />
          )
        }
      >
        {classItem ? <Pencil aria-hidden /> : (<><Plus aria-hidden /> Tambah kelas</>)}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-2xl">{classItem ? "Ubah kelas" : "Kelas baru"}</DialogTitle>
          <DialogDescription>
            {classItem
              ? `Saat ini ${classItem.enrolledCount} peserta. Kuota tidak bisa di bawah jumlah peserta.`
              : "Kelas langsung tampil untuk mahasiswa pada semester yang dipilih."}
          </DialogDescription>
        </DialogHeader>

        <form action={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="semesterId">Semester</Label>
            <NativeSelect id="semesterId" name="semesterId" defaultValue={classItem?.semesterId ?? semesters.find((s) => s.isCurrent)?.id} required>
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.isCurrent ? " (berjalan)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="grid grid-cols-[8rem_1fr] gap-3">
            <div className="grid gap-2">
              <Label htmlFor="kode">Kode</Label>
              <Input id="kode" name="kode" defaultValue={classItem?.code} required maxLength={20} className="h-10 font-mono" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mataKuliah">Mata kuliah</Label>
              <Input id="mataKuliah" name="mataKuliah" defaultValue={classItem?.courseName} required maxLength={120} className="h-10" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="sks">SKS</Label>
              <Input id="sks" name="sks" type="number" min={1} max={6} defaultValue={classItem?.credits ?? 3} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="kuota">Kuota</Label>
              <Input id="kuota" name="kuota" type="number" min={classItem?.enrolledCount ?? 0} max={1000} defaultValue={classItem?.quota ?? 30} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hari">Hari</Label>
              <NativeSelect id="hari" name="hari" defaultValue={classItem?.weekday ?? "monday"}>
                {WEEKDAYS.map((h) => (
                  <option key={h} value={h}>
                    {capitalize(h)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="jamMulai">Jam mulai</Label>
              <Input id="jamMulai" name="jamMulai" type="time" defaultValue={classItem?.startTime.slice(0, 5) ?? "08:00"} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="jamSelesai">Jam selesai</Label>
              <Input id="jamSelesai" name="jamSelesai" type="time" defaultValue={classItem?.endTime.slice(0, 5) ?? "10:00"} required className="h-10" />
            </div>
          </div>

          <Button type="submit" size="lg" className="mt-2 h-11" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Simpan
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Two steps without a dialog: the first click asks for confirmation. */
export function DeleteClassButton({ id, code, enrolledCount }: { id: string; code: string; enrolledCount: number }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  if (enrolledCount > 0) {
    return (
      <Button variant="ghost" size="icon" disabled title="Sudah memiliki peserta" aria-label={`Hapus ${code} (tidak bisa, sudah ada peserta)`}>
        <Trash2 aria-hidden />
      </Button>
    );
  }

  return confirming ? (
    <Button
      variant="destructive"
      size="sm"
      disabled={pending}
      onBlur={() => setConfirming(false)}
      autoFocus
      onClick={() =>
        start(async () => {
          const r = await deleteClassAction(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          setConfirming(false);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : "Yakin hapus?"}
    </Button>
  ) : (
    <Button variant="ghost" size="icon" aria-label={`Hapus ${code}`} onClick={() => setConfirming(true)}>
      <Trash2 aria-hidden />
    </Button>
  );
}
