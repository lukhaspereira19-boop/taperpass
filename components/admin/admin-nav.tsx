"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BadgePercent, FlaskConical, LayoutDashboard, Settings, Store } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/admin", label: "Painel", icon: LayoutDashboard, exact: true },
  { href: "/admin/barbearias", label: "Barbearias", icon: Store },
  { href: "/admin/planos", label: "Planos e taxas", icon: BadgePercent },
  { href: "/admin/testes", label: "Usuários de teste", icon: FlaskConical },
  { href: "/admin/configuracoes", label: "Configurações", icon: Settings },
];

export function AdminNav({ variant }: { variant: "side" | "top" }) {
  const path = usePathname();
  const active = (href: string, exact?: boolean) => (exact ? path === href : path === href || path.startsWith(`${href}/`));
  return (
    <nav aria-label="Menu" className={variant === "side" ? "space-y-1" : "flex gap-1 overflow-x-auto"}>
      {ITEMS.map(({ href, label, icon: Icon, exact }) => (
        <Link key={href} href={href}
          className={cn(
            "flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors",
            active(href, exact) ? "bg-white text-brand-ink shadow-sm" : "text-white/75 hover:bg-white/10 hover:text-white",
          )}>
          <Icon className="h-4 w-4 shrink-0" aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}
