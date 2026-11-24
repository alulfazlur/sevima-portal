import { AppShell } from "@/components/app-shell";
import type { NavItem } from "@/components/nav-links";
import { requireUser } from "@/lib/auth";

const NAV: NavItem[] = [{ href: "/finance", label: "Tagihan", icon: "wallet", exact: true }];

export default async function FinanceLayout({ children }: LayoutProps<"/finance">) {
  const { user } = await requireUser("finance_admin");
  return (
    <AppShell user={user} nav={NAV}>
      {children}
    </AppShell>
  );
}
