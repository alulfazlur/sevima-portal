import { LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import { ROLE_LABEL } from "@/lib/roles";
import type { Role } from "@/server/core";
import { NavLinks, type NavItem } from "./nav-links";

export function AppShell({
  user,
  nav,
  children,
}: {
  user: { name: string; role: Role; institutionName: string };
  nav: NavItem[];
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 md:px-6">
          <div className="min-w-0">
            <p className="font-display text-lg leading-none tracking-tight">
              Portal<span className="text-primary">.</span>
            </p>
            <p className="eyebrow mt-1 truncate">{user.institutionName}</p>
          </div>

          <div className="ml-4">
            <NavLinks items={nav} variant="desktop" />
          </div>

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-none">{user.name}</p>
              <p className="eyebrow mt-1">{ROLE_LABEL[user.role]}</p>
            </div>
            <form action={logout}>
              <button
                type="submit"
                className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2"
                aria-label="Keluar"
              >
                <LogOut className="size-4" aria-hidden />
              </button>
            </form>
          </div>
        </div>
      </header>

      <NavLinks items={nav} variant="mobile" />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-6 md:py-10">{children}</main>
    </div>
  );
}
