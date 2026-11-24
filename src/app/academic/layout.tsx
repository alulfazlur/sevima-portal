import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [
  { href: "/academic", label: "Kelas", icon: "classes", exact: true },
  { href: "/academic/periods", label: "Periode KRS", icon: "period" },
];

export default async function AcademicLayout({ children }: LayoutProps<"/academic">) {
  const { user } = await requireUser("academic_admin");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
