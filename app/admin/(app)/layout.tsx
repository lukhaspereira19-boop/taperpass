import { redirect } from "next/navigation";
import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { pendingSignups } from "@/lib/approvals";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { AdminNav } from "@/components/admin/admin-nav";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Área do Super Admin: exige login + profiles.is_platform_admin. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: me } = await supabase.from("profiles").select("is_platform_admin, username, full_name").eq("id", user.id).maybeSingle();
  if (!me?.is_platform_admin) redirect("/admin/login");

  const pending = (await pendingSignups()).length;
  const bell = (
    <Link href="/admin/aprovacoes" aria-label={`Aprovações pendentes: ${pending}`} title="Aprovações de contas"
      className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white">
      <Bell className="h-5 w-5" aria-hidden />
      {pending > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-red px-1 text-[11px] font-bold text-white">
          {pending > 99 ? "99+" : pending}
        </span>
      )}
    </Link>
  );

  const signOut = (
    <form action="/admin/sair" method="post">
      <button className="flex items-center gap-2 text-xs text-white/70 hover:text-white">
        <LogOut className="h-4 w-4" aria-hidden /> Sair
      </button>
    </form>
  );

  return (
    <div className="min-h-dvh bg-muted/40 md:flex">
      {/* Menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-brand-ink text-white md:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <Emblem size={44} className="rounded-full bg-white" />
          <span className="font-condensed text-xl font-bold uppercase tracking-wider">TaperPass</span>
          <div className="ml-auto">{bell}</div>
        </div>
        <PoleStripe />
        <div className="flex-1 overflow-y-auto px-3 py-4"><AdminNav variant="side" /></div>
        <div className="space-y-2 border-t border-white/10 px-5 py-4">
          <p className="truncate text-sm font-medium">{me.full_name ?? me.username}</p>
          <p className="truncate text-xs text-white/50">@{me.username ?? user.email}</p>
          {signOut}
        </div>
      </aside>

      {/* Topo (celular) */}
      <header className="bg-brand-ink text-white md:hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <Emblem size={32} className="rounded-full bg-white" />
          <span className="font-condensed text-lg font-bold uppercase tracking-wider">TaperPass</span>
          <div className="ml-auto flex items-center gap-2">{bell}{signOut}</div>
        </div>
        <div className="px-2 pb-2"><AdminNav variant="top" /></div>
        <PoleStripe />
      </header>

      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">{children}</div>
      </main>
    </div>
  );
}
