"use client";

import {
  BookOpen,
  CalendarRange,
  ClipboardList,
  KeyRound,
  LayoutList,
  Receipt,
  Upload,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  receipt: Receipt,
  book: BookOpen,
  enrollment: ClipboardList,
  wallet: Wallet,
  classes: LayoutList,
  period: CalendarRange,
  upload: Upload,
  key: KeyRound,
};

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; exact?: boolean };

/**
 * Dua tampilan dari satu set tautan: tab horizontal di layar lebar (di dalam
 * header) dan bilah bawah di ponsel (area jempol). Bilah bawah harus dirender
 * di luar elemen ber-backdrop-filter agar `fixed` menempel ke viewport.
 */
export function NavLinks({ items, variant }: { items: NavItem[]; variant: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const active = (i: NavItem) => (i.exact ? pathname === i.href : pathname.startsWith(i.href));

  if (variant === "desktop") {
    return (
      <nav className="hidden gap-1 md:flex" aria-label="Navigasi utama">
        {items.map((i) => {
          const Icon = ICONS[i.icon];
          return (
            <Link
              key={i.href}
              href={i.href}
              aria-current={active(i) ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                active(i) && "bg-accent text-accent-foreground hover:text-accent-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {i.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="mx-auto flex max-w-md">
        {items.map((i) => {
          const Icon = ICONS[i.icon];
          return (
            <li key={i.href} className="flex-1">
              <Link
                href={i.href}
                aria-current={active(i) ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 text-[0.7rem] font-medium text-muted-foreground transition-colors",
                  active(i) && "text-primary",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
