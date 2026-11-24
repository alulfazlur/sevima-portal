"use client";

import { Check, Copy, KeyRound, Loader2, TriangleAlert } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createApiKeyAction, revokeApiKeyAction } from "../actions";

export function CreateKeyForm() {
  const [pending, start] = useTransition();
  const [baru, setBaru] = useState<{ key: string; prefix: string } | null>(null);
  const [salin, setSalin] = useState(false);

  return (
    <div className="space-y-5">
      <form
        action={(fd) =>
          start(async () => {
            const r = await createApiKeyAction(String(fd.get("nama") ?? ""));
            if (r.ok && r.data) {
              setBaru(r.data);
              setSalin(false);
            } else if (!r.ok) toast.error(r.error);
          })
        }
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <div className="grid flex-1 gap-2">
          <Label htmlFor="nama">Nama mitra</Label>
          <Input id="nama" name="nama" placeholder="mis. Bank Mitra, Perpustakaan Nasional" required minLength={2} maxLength={80} className="h-10" />
        </div>
        <Button type="submit" className="h-10" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />}
          Buat API key
        </Button>
      </form>

      {baru && (
        <div role="status" className="rise rounded-xl border border-belum/30 bg-belum-bg p-4 md:p-5">
          <p className="flex items-center gap-2 font-medium text-belum">
            <TriangleAlert className="size-4" aria-hidden /> Salin sekarang — key tidak akan ditampilkan lagi
          </p>
          <p className="mt-1 text-sm text-foreground/80">
            Server hanya menyimpan hash key. Jika hilang, cabut dan buat key baru.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-card px-3 py-2.5 font-mono text-xs">
              {baru.key}
            </code>
            <Button
              variant="outline"
              className="h-10 shrink-0"
              onClick={async () => {
                await navigator.clipboard.writeText(baru.key);
                setSalin(true);
              }}
            >
              {salin ? <Check aria-hidden /> : <Copy aria-hidden />}
              {salin ? "Tersalin" : "Salin"}
            </Button>
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => setBaru(null)}>
            Sudah saya simpan
          </Button>
        </div>
      )}
    </div>
  );
}

export function RevokeButton({ id, nama }: { id: string; nama: string }) {
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [pending, start] = useTransition();

  return konfirmasi ? (
    <Button
      variant="destructive"
      size="sm"
      autoFocus
      disabled={pending}
      onBlur={() => setKonfirmasi(false)}
      onClick={() =>
        start(async () => {
          const r = await revokeApiKeyAction(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          setKonfirmasi(false);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : "Yakin cabut?"}
    </Button>
  ) : (
    <Button variant="outline" size="sm" aria-label={`Cabut key ${nama}`} onClick={() => setKonfirmasi(true)}>
      Cabut
    </Button>
  );
}
