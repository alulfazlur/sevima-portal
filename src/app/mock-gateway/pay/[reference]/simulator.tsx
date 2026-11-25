"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { simulatePayment, type SimulationResult } from "./actions";

export function Simulator({ reference, testTools }: { reference: string; testTools: boolean }) {
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [fixedId, setFixedId] = useState(false);
  const [techOpen, setTechOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();

  // Normal users go straight back to the portal after a successful webhook; the technical
  // result is only shown when "Opsi pengujian" is open (or when something went wrong).
  const send = (event: "payment.success" | "payment.expired") =>
    start(async () => {
      const res = await simulatePayment(reference, event, fixedId);
      if (res.ok && res.httpStatus === 200 && !techOpen) {
        router.push("/student");
        return;
      }
      setResult(res);
    });

  return (
    <div className="space-y-5">
      <div className="grid gap-3">
        <Button className="h-12" disabled={pending} onClick={() => send("payment.success")}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Bayar
        </Button>
      </div>

      {testTools && (
        <details className="text-sm" onToggle={(e) => setTechOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-muted-foreground">Opsi pengujian</summary>
          <label className="mt-3 flex items-start gap-3">
            <input
              type="checkbox"
              checked={fixedId}
              onChange={(e) => setFixedId(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--primary)]"
            />
            <span>
              Pakai <code className="font-mono text-xs">event_id</code> tetap
              <span className="block text-muted-foreground">
                Kirim dua kali untuk menguji idempotensi: pengiriman kedua dibalas &quot;duplikat&quot;.
              </span>
            </span>
          </label>
          <Button
            variant="outline"
            className="mt-4 h-12 w-full"
            disabled={pending}
            onClick={() => send("payment.expired")}
          >
            Simulasikan kedaluwarsa
          </Button>
        </details>
      )}

      {result && (
        <div role="status" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          {result.ok ? (
            <>
              <p>
                Respons webhook aplikasi:{" "}
                <span className="font-mono font-medium">HTTP {result.httpStatus}</span>
              </p>
              <pre className="overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{result.response}</pre>
              <details>
                <summary className="cursor-pointer text-muted-foreground">Payload yang dikirim</summary>
                <pre className="mt-2 overflow-x-auto rounded bg-muted p-3 font-mono text-xs">{result.sent}</pre>
              </details>
            </>
          ) : (
            <p className="text-destructive">{result.error}</p>
          )}
        </div>
      )}

      <Link href="/student" className={buttonVariants({ variant: "ghost", className: "w-full" })}>
        Kembali ke portal
      </Link>
    </div>
  );
}
