import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { demoFlag, testToolsEnabled } from "@/lib/flags";
import { formatCurrency } from "@/lib/format";
import { decodeMockReference } from "@/server/gateway";
import { Simulator } from "./simulator";

export const metadata: Metadata = { title: "Mock Payment Gateway" };
export const dynamic = "force-dynamic";

export default async function MockPayPage(props: PageProps<"/mock-gateway/pay/[reference]">) {
  if (!demoFlag("MOCK_GATEWAY_ENABLED")) notFound();
  const { reference } = await props.params;
  const charge = decodeMockReference(reference);
  if (!charge) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <p className="eyebrow">Mock Payment Gateway · bukan pembayaran sungguhan</p>
      <h1 className="mt-3 text-4xl">Selesaikan pembayaran</h1>

      <dl className="my-8 divide-y rounded-xl border bg-card text-sm">
        <div className="flex justify-between gap-4 p-4">
          <dt className="text-muted-foreground">Institusi</dt>
          <dd className="font-mono">{charge.institution}</dd>
        </div>
        <div className="flex justify-between gap-4 p-4">
          <dt className="text-muted-foreground">Nomor tagihan</dt>
          <dd className="font-mono">{charge.number}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 p-4">
          <dt className="text-muted-foreground">Jumlah</dt>
          <dd className="figure text-3xl">{formatCurrency(charge.amount)}</dd>
        </div>
      </dl>

      <Simulator reference={reference} testTools={testToolsEnabled()} />
    </main>
  );
}
