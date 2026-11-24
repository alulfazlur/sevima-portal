import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import mahasiswa" };

export default async function OperatorPage() {
  await requireUser("operator");
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="rise">
        <p className="eyebrow">Operator kampus</p>
        <h1 className="mt-2 text-4xl md:text-5xl">Import mahasiswa</h1>
        <p className="mt-3 max-w-prose text-sm text-muted-foreground">
          Setiap baris divalidasi sendiri-sendiri. Mahasiswa yang lolos langsung mendapat akun dan tagihan UKT
          semester berjalan, sehingga bisa membayar lalu mengisi KRS.
        </p>
      </header>
      <div className="rise" style={{ "--i": 1 } as React.CSSProperties}>
        <ImportForm />
      </div>
    </div>
  );
}
