import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [
  { href: "/student", label: "Tagihan", icon: "receipt", exact: true },
  { href: "/student/classes", label: "Kelas", icon: "book" },
  { href: "/student/enrollment", label: "KRS saya", icon: "enrollment" },
];

export default async function StudentLayout({ children }: LayoutProps<"/student">) {
  const { user } = await requireUser("student");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
