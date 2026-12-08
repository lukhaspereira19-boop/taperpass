import { LogOut } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { CreateShopForm } from "@/components/dashboard/create-shop-form";
import { Panel } from "@/components/dashboard/section";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ROLE = { owner: "Dono", manager: "Gerente", barber: "Barbeiro" } as const;

export default async function PainelHome({ searchParams }: { searchParams: { nova?: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/painel");

  const { data: memberships } = await supabase
    .from("barbershop_members")
    .select("role, barbershops(id, name, slug)")
    .eq("user_id", user.id);

  const list = (memberships ?? []).map((m) => ({
    role: m.role as keyof typeof ROLE,
    shop: m.barbershops as unknown as { id: string; name: string; slug: string },
  }));
  if (list.length === 1 && !searchParams.nova) redirect(`/painel/${list[0].shop.id}`);

  return (
    <main className="min-h-dvh">
      <header className="bg-brand-ink text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Emblem size={36} className="rounded-full bg-white" />
          <span className="font-condensed text-lg font-bold uppercase tracking-wider">Painel TaperPass</span>
          <form action="/auth/signout" method="post" className="ml-auto">
            <button className="flex items-center gap-2 rounded-md border border-white/30 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/10">
              <LogOut className="h-4 w-4" aria-hidden /> Sair
            </button>
          </form>
        </div>
        <PoleStripe />
      </header>
      <div className="mx-auto max-w-3xl space-y-6 p-4">
        {list.length > 0 && (
          <Panel title="Suas barbearias">
            {list.map(({ role, shop }) => (
              <Link key={shop.id} href={`/painel/${shop.id}`} className="flex items-center justify-between rounded-lg border-2 p-3 transition hover:border-brand-blue">
                <span className="font-medium">{shop.name}<span className="block text-xs text-muted-foreground">/{shop.slug}</span></span>
                <span className="text-xs uppercase tracking-wider text-muted-foreground">{ROLE[role]}</span>
              </Link>
            ))}
          </Panel>
        )}
        <Panel title="Cadastrar barbearia">
          <CreateShopForm />
        </Panel>
      </div>
    </main>
  );
}
