import Link from "next/link";
import { ArrowLeftRight, ExternalLink, LogOut } from "lucide-react";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { ShopNav, type NavGroup } from "@/components/dashboard/shop-nav";
import { isAdmin, requireMember } from "@/lib/panel";

const ROLE_LABEL = { owner: "Dono", manager: "Gerente", barber: "Barbeiro" } as const;

export default async function ShopPanelLayout({ params, children }: { params: { shopId: string }; children: React.ReactNode }) {
  const { supabase, shop, role, user } = await requireMember(params.shopId);
  const { data: state } = await supabase.rpc("platform_billing_state", { p_barbershop_id: shop.id });
  const { data: billing } = role === "owner"
    ? await supabase.from("barbershop_billing_accounts").select("platform_billing_status").eq("barbershop_id", shop.id).maybeSingle()
    : { data: null };
  const { data: me } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  const trialDays = Math.ceil((new Date(shop.trial_ends_at).getTime() - Date.now()) / 86_400_000);
  const billingOn = ["pending", "active"].includes(billing?.platform_billing_status ?? "");
  const banner = state === "exempt" ? null
    : state === "blocked" ? { tone: "red", text: "Agenda online pausada: mensalidade TaperPass com 7+ dias de atraso. Regularize para voltar a receber agendamentos." }
    : state === "warning" ? { tone: "red", text: "Mensalidade TaperPass em atraso. Com 7 dias de atraso a agenda online é pausada." }
    : role === "owner" && !billingOn && trialDays <= 7 ? { tone: "blue", text: `Seu teste grátis termina em ${trialDays} dia(s). Ative a mensalidade para não pausar a agenda.` }
    : null;

  const base = `/painel/${shop.id}`;
  const admin = isAdmin(role);
  const groups: NavGroup[] = [
    { title: "Operação", items: [
      { href: base, label: "Início", icon: "home", exact: true },
      { href: `${base}/agenda`, label: "Agenda", icon: "agenda" },
      { href: `${base}/bloqueios`, label: "Bloqueios", icon: "blocks" },
      { href: `${base}/google-agenda`, label: "Google Agenda", icon: "google" },
    ] },
    { title: "Cadastros", items: [
      ...(admin ? [{ href: `${base}/servicos`, label: "Serviços", icon: "services" }] : []),
      { href: `${base}/barbeiros`, label: admin ? "Barbeiros" : "Meus horários", icon: admin ? "barbers" : "hours" },
      ...(admin ? [{ href: `${base}/clube`, label: "Clube de assinaturas", icon: "club" }] : []),
    ] },
    ...(role === "owner" ? [{ title: "Financeiro", items: [{ href: `${base}/recebimentos`, label: "Recebimentos", icon: "money" }] }] : []),
    ...(admin ? [{ title: "Barbearia", items: [{ href: `${base}/configuracoes`, label: "Configurações", icon: "settings" }] }] : []),
  ];

  const logo = shop.logo_url
    ? <img src={shop.logo_url} alt="" className="h-full w-full rounded-full bg-white object-cover" />
    : <Emblem size={48} className="h-full w-full rounded-full bg-white" />;
  const signOut = (
    <form action="/auth/signout" method="post">
      <button className="flex items-center gap-2 text-xs text-white/70 hover:text-white"><LogOut className="h-4 w-4" aria-hidden /> Sair</button>
    </form>
  );

  return (
    <div className="min-h-dvh bg-muted/40 md:flex">
      {/* Menu lateral (computador) */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-brand-ink text-white md:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full ring-2 ring-white/20">{logo}</div>
          <div className="min-w-0">
            <p className="truncate font-condensed text-lg font-bold uppercase leading-tight tracking-wide">{shop.name}</p>
            <Link href={`/${shop.slug}`} target="_blank" className="inline-flex items-center gap-1 text-xs text-white/60 hover:text-white">
              Ver página <ExternalLink className="h-3 w-3" aria-hidden />
            </Link>
          </div>
        </div>
        <PoleStripe />
        <div className="flex-1 overflow-y-auto px-3 py-5"><ShopNav groups={groups} variant="side" /></div>
        <div className="space-y-2 border-t border-white/10 px-5 py-4">
          <p className="truncate text-sm font-medium">{me?.full_name ?? user.email}</p>
          <p className="text-xs text-white/50">{ROLE_LABEL[role]}</p>
          <div className="flex items-center justify-between">
            <Link href="/painel?nova=1" className="flex items-center gap-2 text-xs text-white/70 hover:text-white">
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Trocar barbearia
            </Link>
            {signOut}
          </div>
        </div>
      </aside>

      {/* Topo (celular) */}
      <header className="sticky top-0 z-20 bg-brand-ink text-white md:hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full">{logo}</div>
          <span className="min-w-0 flex-1 truncate font-condensed text-lg font-bold uppercase tracking-wide">{shop.name}</span>
          <Link href={`/${shop.slug}`} target="_blank" aria-label="Ver página" className="text-white/70 hover:text-white"><ExternalLink className="h-4 w-4" /></Link>
          {signOut}
        </div>
        <div className="px-2 pb-2"><ShopNav groups={groups} variant="top" /></div>
        <PoleStripe />
      </header>

      <div className="min-w-0 flex-1">
        {banner && (
          <Link href={`${base}/recebimentos`}
            className={`block px-4 py-2 text-center text-sm font-medium ${banner.tone === "red" ? "bg-brand-red text-white" : "bg-accent text-accent-foreground"}`}>
            {banner.text} {role === "owner" && <span className="underline">Resolver</span>}
          </Link>
        )}
        <main className="mx-auto max-w-6xl space-y-6 p-4 pb-16 md:p-8">{children}</main>
      </div>
    </div>
  );
}
