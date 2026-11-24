import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { demoFlag } from "@/lib/flags";
import { HOME_BY_ROLE } from "@/lib/roles";
import { LoginForm, type DemoGroup } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };

// Read from env at request time, not at build time.
export const dynamic = "force-dynamic";

// Must match the accounts in src/db/seed.ts.
const DEMO: DemoGroup[] = [
  {
    campus: "Universitas Cendekia Nusantara (UCD)",
    accounts: [
      { label: "Mahasiswa", email: "mhs1@ucd.test", note: "paid" },
      { label: "Mahasiswa", email: "mhs2@ucd.test", note: "belum bayar" },
      { label: "Mahasiswa", email: "mhs3@ucd.test", note: "expired" },
      { label: "Admin Keuangan", email: "keuangan@ucd.test" },
      { label: "Admin Akademik", email: "akademik@ucd.test" },
      { label: "Operator", email: "operator@ucd.test" },
    ],
  },
  {
    campus: "Institut Teknologi Bahari (ITBH)",
    accounts: [
      { label: "Mahasiswa", email: "mhs1@itbh.test", note: "paid" },
      { label: "Mahasiswa", email: "mhs2@itbh.test", note: "belum bayar" },
      { label: "Admin Keuangan", email: "keuangan@itbh.test" },
      { label: "Admin Akademik", email: "akademik@itbh.test" },
      { label: "Operator", email: "operator@itbh.test" },
    ],
  },
];

const STEPS = [
  { n: "01", title: "Bayar UKT", content: "Tagihan semester berjalan, dibayar lewat gateway." },
  { n: "02", title: "Status lunas", content: "Notifikasi pembayaran memperbarui tagihan otomatis." },
  { n: "03", title: "Isi KRS", content: "Pilih kelas sesuai sisa kuota. Terbuka setelah lunas." },
];

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(HOME_BY_ROLE[user.role]);

  const showDemo = demoFlag("SHOW_DEMO_ACCOUNTS");

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-primary-foreground lg:flex">
        <p className="font-display text-xl tracking-tight">
          Portal<span className="opacity-60">.</span>
        </p>

        <div>
          <h1 className="rise text-[clamp(3rem,6vw,6rem)] leading-[0.92] tracking-[-0.035em]">
            Bayar UKT.
            <br />
            <span className="italic opacity-70">Lalu isi KRS.</span>
          </h1>
          <ol className="mt-14 grid gap-6">
            {STEPS.map((l, i) => (
              <li
                key={l.n}
                className="rise grid grid-cols-[3rem_1fr] items-baseline gap-4 border-t border-primary-foreground/20 pt-4"
                style={{ "--i": i + 2 } as React.CSSProperties}
              >
                <span className="font-display text-sm tabular-nums opacity-60">{l.n}</span>
                <div>
                  <p className="font-display text-xl">{l.title}</p>
                  <p className="mt-1 max-w-sm text-sm opacity-70">{l.content}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="eyebrow !text-primary-foreground/60">Satu platform · banyak kampus</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="rise w-full max-w-sm">
          <p className="font-display mb-8 text-xl tracking-tight lg:hidden">
            Portal<span className="text-primary">.</span>
          </p>
          <h2 className="text-3xl tracking-tight">Masuk</h2>
          <p className="mt-2 mb-8 text-sm text-muted-foreground">
            Gunakan akun yang diberikan kampus Anda.
          </p>
          <LoginForm demo={showDemo ? { password: "demo12345", groups: DEMO } : undefined} />
        </div>
      </main>
    </div>
  );
}
