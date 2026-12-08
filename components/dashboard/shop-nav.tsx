"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Ban, BarChart3, CalendarDays, CalendarSync, Clock, Crown, LayoutDashboard, Scissors, Settings, Users, Wallet, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  home: LayoutDashboard, agenda: CalendarDays, blocks: Ban, services: Scissors, barbers: Users, hours: Clock,
  club: Crown, money: Wallet, chart: BarChart3, google: CalendarSync, settings: Settings,
};
export type NavGroup = { title: string; items: { href: string; label: string; icon: string; exact?: boolean }[] };

export function ShopNav({ groups, variant }: { groups: NavGroup[]; variant: "side" | "top" }) {
  const path = usePathname();
  const active = (href: string, exact?: boolean) => (exact ? path === href : path === href || path.startsWith(`${href}/`));
  const link = (i: NavGroup["items"][number]) => {
    const Icon = ICONS[i.icon] ?? LayoutDashboard;
    return (
      <Link key={i.href} href={i.href}
        className={cn(
          "flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors",
          active(i.href, i.exact) ? "bg-white text-brand-ink shadow-sm" : "text-white/75 hover:bg-white/10 hover:text-white",
        )}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden />{i.label}
      </Link>
    );
  };
  if (variant === "top") {
    return <nav aria-label="Menu" className="flex gap-1 overflow-x-auto">{groups.flatMap((g) => g.items).map(link)}</nav>;
  }
  return (
    <nav aria-label="Menu" className="space-y-5">
      {groups.map((g) => (
        <div key={g.title} className="space-y-1">
          <p className="px-3 font-condensed text-[11px] font-bold uppercase tracking-[0.2em] text-white/40">{g.title}</p>
          {g.items.map(link)}
        </div>
      ))}
    </nav>
  );
}
