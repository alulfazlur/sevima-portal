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
  const [newKey, setNewKey] = useState<{ key: string; prefix: string } | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-5">
      <form
        action={(fd) =>
          start(async () => {
            const r = await createApiKeyAction(String(fd.get("nama") ?? ""));
            if (r.ok && r.data) {
              setNewKey(r.data);
              setCopied(false);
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

      {newKey && (
        <div role="status" className="rise rounded-xl border border-unpaid/30 bg-unpaid-bg p-4 md:p-5">
          <p className="flex items-center gap-2 font-medium text-unpaid">
            <TriangleAlert className="size-4" aria-hidden /> Salin sekarang — key tidak akan ditampilkan lagi
          </p>
          <p className="mt-1 text-sm text-foreground/80">
            Server hanya menyimpan hash key. Jika hilang, cabut dan buat key baru.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-card px-3 py-2.5 font-mono text-xs">
              {newKey.key}
            </code>
            <Button
              variant="outline"
              className="h-10 shrink-0"
              onClick={async () => {
                await navigator.clipboard.writeText(newKey.key);
                setCopied(true);
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? "Tersalin" : "Salin"}
            </Button>
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => setNewKey(null)}>
            Sudah saya simpan
          </Button>
        </div>
      )}
    </div>
  );
}

export function RevokeButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  return confirming ? (
    <Button
      variant="destructive"
      size="sm"
      autoFocus
      disabled={pending}
      onBlur={() => setConfirming(false)}
      onClick={() =>
        start(async () => {
          const r = await revokeApiKeyAction(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          setConfirming(false);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : "Yakin cabut?"}
    </Button>
  ) : (
    <Button variant="outline" size="sm" aria-label={`Cabut key ${name}`} onClick={() => setConfirming(true)}>
      Cabut
    </Button>
  );
}
