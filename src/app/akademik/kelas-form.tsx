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

export type KelasRow = {
  id: string;
  kode: string;
  mataKuliah: string;
  sks: number;
  kuota: number;
  terisi: number;
  hari: string;
  jamMulai: string;
  jamSelesai: string;
  semesterId: string;
};

const HARI = ["senin", "selasa", "rabu", "kamis", "jumat", "sabtu"];
const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

export function ClassFormDialog({
  semesters,
  kelas,
}: {
  semesters: { id: string; nama: string; isBerjalan: boolean }[];
  kelas?: KelasRow;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  function submit(formData: FormData) {
    start(async () => {
      const r = await saveClassAction(kelas?.id ?? null, formData);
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
          kelas ? (
            <Button variant="ghost" size="icon" aria-label={`Ubah ${kelas.kode}`} />
          ) : (
            <Button className="h-10" />
          )
        }
      >
        {kelas ? <Pencil aria-hidden /> : (<><Plus aria-hidden /> Tambah kelas</>)}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-2xl">{kelas ? "Ubah kelas" : "Kelas baru"}</DialogTitle>
          <DialogDescription>
            {kelas
              ? `Saat ini ${kelas.terisi} peserta. Kuota tidak bisa di bawah jumlah peserta.`
              : "Kelas langsung tampil untuk mahasiswa pada semester yang dipilih."}
          </DialogDescription>
        </DialogHeader>

        <form action={submit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="semesterId">Semester</Label>
            <NativeSelect id="semesterId" name="semesterId" defaultValue={kelas?.semesterId ?? semesters.find((s) => s.isBerjalan)?.id} required>
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nama}
                  {s.isBerjalan ? " (berjalan)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="grid grid-cols-[8rem_1fr] gap-3">
            <div className="grid gap-2">
              <Label htmlFor="kode">Kode</Label>
              <Input id="kode" name="kode" defaultValue={kelas?.kode} required maxLength={20} className="h-10 font-mono" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="mataKuliah">Mata kuliah</Label>
              <Input id="mataKuliah" name="mataKuliah" defaultValue={kelas?.mataKuliah} required maxLength={120} className="h-10" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="sks">SKS</Label>
              <Input id="sks" name="sks" type="number" min={1} max={6} defaultValue={kelas?.sks ?? 3} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="kuota">Kuota</Label>
              <Input id="kuota" name="kuota" type="number" min={kelas?.terisi ?? 0} max={1000} defaultValue={kelas?.kuota ?? 30} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="hari">Hari</Label>
              <NativeSelect id="hari" name="hari" defaultValue={kelas?.hari ?? "senin"}>
                {HARI.map((h) => (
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
              <Input id="jamMulai" name="jamMulai" type="time" defaultValue={kelas?.jamMulai.slice(0, 5) ?? "08:00"} required className="h-10" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="jamSelesai">Jam selesai</Label>
              <Input id="jamSelesai" name="jamSelesai" type="time" defaultValue={kelas?.jamSelesai.slice(0, 5) ?? "10:00"} required className="h-10" />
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

/** Dua langkah tanpa dialog: klik pertama meminta konfirmasi. */
export function DeleteClassButton({ id, kode, terisi }: { id: string; kode: string; terisi: number }) {
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [pending, start] = useTransition();

  if (terisi > 0) {
    return (
      <Button variant="ghost" size="icon" disabled title="Sudah memiliki peserta" aria-label={`Hapus ${kode} (tidak bisa, sudah ada peserta)`}>
        <Trash2 aria-hidden />
      </Button>
    );
  }

  return konfirmasi ? (
    <Button
      variant="destructive"
      size="sm"
      disabled={pending}
      onBlur={() => setKonfirmasi(false)}
      autoFocus
      onClick={() =>
        start(async () => {
          const r = await deleteClassAction(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          setKonfirmasi(false);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : "Yakin hapus?"}
    </Button>
  ) : (
    <Button variant="ghost" size="icon" aria-label={`Hapus ${kode}`} onClick={() => setKonfirmasi(true)}>
      <Trash2 aria-hidden />
    </Button>
  );
}
