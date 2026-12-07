"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function PanelNav({ items }: { items: { href: string; label: string }[] }) {
  const path = usePathname();
  const active = (href: string) => (href.split("/").length <= 3 ? path === href : path.startsWith(href));
  return (
    <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2 pb-2">
      {items.map((i) => (
        <Link key={i.href} href={i.href}
          className={cn("whitespace-nowrap rounded-md px-3 py-1.5 font-condensed text-sm uppercase tracking-wider transition",
            active(i.href) ? "bg-white font-bold text-brand-ink" : "text-white/70 hover:text-white")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
