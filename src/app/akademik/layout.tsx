import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [
  { href: "/akademik", label: "Kelas", icon: "kelas", exact: true },
  { href: "/akademik/periode", label: "Periode KRS", icon: "periode" },
];

export default async function AcademicLayout({ children }: LayoutProps<"/akademik">) {
  const { user } = await requireUser("admin_akademik");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
