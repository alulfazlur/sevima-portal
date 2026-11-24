"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { simulasi, type SimulasiHasil } from "./actions";

export function Simulator({ reference }: { reference: string }) {
  const [hasil, setHasil] = useState<SimulasiHasil | null>(null);
  const [idTetap, setIdTetap] = useState(false);
  const [pending, start] = useTransition();

  const kirim = (event: "payment.success" | "payment.expired") =>
    start(async () => setHasil(await simulasi(reference, event, idTetap)));

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Button className="h-12" disabled={pending} onClick={() => kirim("payment.success")}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Bayar (payment.success)
        </Button>
        <Button variant="outline" className="h-12" disabled={pending} onClick={() => kirim("payment.expired")}>
          Kedaluwarsakan (payment.expired)
        </Button>
      </div>

      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={idTetap}
          onChange={(e) => setIdTetap(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span>
          Pakai <code className="font-mono text-xs">event_id</code> tetap
          <span className="block text-muted-foreground">
            Kirim dua kali untuk menguji idempotensi: pengiriman kedua dibalas &quot;duplikat&quot;.
          </span>
        </span>
      </label>

      {hasil && (
        <div role="status" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          {hasil.ok ? (
            <>
              <p>
                Respons webhook aplikasi:{" "}
                <span className="font-mono font-medium">HTTP {hasil.httpStatus}</span>
              </p>
              <pre className="overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{hasil.response}</pre>
              <details>
                <summary className="cursor-pointer text-muted-foreground">Payload yang dikirim</summary>
                <pre className="mt-2 overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{hasil.dikirim}</pre>
              </details>
            </>
          ) : (
            <p className="text-destructive">{hasil.error}</p>
          )}
        </div>
      )}

      <Link href="/mahasiswa" className={buttonVariants({ variant: "ghost", className: "w-full" })}>
        Kembali ke portal
      </Link>
    </div>
  );
}
