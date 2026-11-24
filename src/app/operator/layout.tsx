import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [
  { href: "/operator", label: "Import mahasiswa", icon: "upload", exact: true },
  { href: "/operator/api-keys", label: "API mitra", icon: "key" },
];

export default async function OperatorLayout({ children }: LayoutProps<"/operator">) {
  const { user } = await requireUser("operator");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
