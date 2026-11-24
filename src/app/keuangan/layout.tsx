import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [{ href: "/keuangan", label: "Tagihan", icon: "wallet", exact: true }];

export default async function KeuanganLayout({ children }: LayoutProps<"/keuangan">) {
  const { user } = await requireUser("admin_keuangan");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
