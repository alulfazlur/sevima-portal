import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [
  { href: "/mahasiswa", label: "Tagihan", icon: "receipt", exact: true },
  { href: "/mahasiswa/kelas", label: "Kelas", icon: "book" },
  { href: "/mahasiswa/krs", label: "KRS saya", icon: "krs" },
];

export default async function MahasiswaLayout({ children }: LayoutProps<"/mahasiswa">) {
  const { user } = await requireUser("mahasiswa");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
