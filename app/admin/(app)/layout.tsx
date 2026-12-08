import Link from "next/link";
import { redirect } from "next/navigation";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Área do Super Admin: exige login + profiles.is_platform_admin. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/admin/login");
  const { data: me } = await supabase.from("profiles").select("is_platform_admin, username").eq("id", user.id).maybeSingle();
  if (!me?.is_platform_admin) redirect("/admin/login");

  return (
    <main className="min-h-dvh">
      <header className="bg-brand-ink text-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <Emblem size={36} className="rounded-full bg-white" />
          <Link href="/admin" className="font-condensed text-lg font-bold uppercase tracking-wider">TaperPass · Super Admin</Link>
          <Link href="/admin/testes" className="ml-auto text-xs underline">Usuários de teste</Link>
          <span className="text-xs text-white/70">{me.username ?? user.email}</span>
          <form action="/auth/signout" method="post"><button className="text-xs underline">Sair</button></form>
        </div>
        <PoleStripe />
      </header>
      <div className="mx-auto max-w-5xl space-y-6 p-4">{children}</div>
    </main>
  );
}
