import Link from "next/link";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { PanelNav } from "@/components/dashboard/panel-nav";
import { isAdmin, requireMember } from "@/lib/panel";

export default async function ShopPanelLayout({ params, children }: { params: { shopId: string }; children: React.ReactNode }) {
  const { supabase, shop, role } = await requireMember(params.shopId);
  const { data: state } = await supabase.rpc("platform_billing_state", { p_barbershop_id: shop.id });
  const { data: billing } = role === "owner"
    ? await supabase.from("barbershop_billing_accounts").select("platform_billing_status").eq("barbershop_id", shop.id).maybeSingle()
    : { data: null };
  const trialDays = Math.ceil((new Date(shop.trial_ends_at).getTime() - Date.now()) / 86_400_000);
  const billingOn = ["pending", "active"].includes(billing?.platform_billing_status ?? "");
  const banner = state === "exempt" ? null
    : state === "blocked" ? { tone: "red", text: "Agenda online pausada: mensalidade TaperPass com 7+ dias de atraso. Regularize para voltar a receber agendamentos." }
    : state === "warning" ? { tone: "red", text: "Mensalidade TaperPass em atraso. Com 7 dias de atraso a agenda online é pausada." }
    : role === "owner" && !billingOn && trialDays <= 7 ? { tone: "blue", text: `Seu teste grátis termina em ${trialDays} dia(s). Ative a mensalidade para não pausar a agenda.` }
    : null;
  const base = `/painel/${shop.id}`;
  const items = [
    { href: base, label: "Início" },
    { href: `${base}/agenda`, label: "Agenda" },
    ...(isAdmin(role) ? [{ href: `${base}/servicos`, label: "Serviços" }] : []),
    { href: `${base}/barbeiros`, label: isAdmin(role) ? "Barbeiros" : "Meus horários" },
    { href: `${base}/bloqueios`, label: "Bloqueios" },
    ...(isAdmin(role) ? [{ href: `${base}/clube`, label: "Clube" }, { href: `${base}/configuracoes`, label: "Ajustes" }] : []),
    ...(role === "owner" ? [{ href: `${base}/recebimentos`, label: "Recebimentos" }] : []),
  ];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 bg-brand-ink text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/painel?nova=1" className="flex min-w-0 items-center gap-2">
            {shop.logo_url
              ? <img src={shop.logo_url} alt="" className="h-9 w-9 shrink-0 rounded-full bg-white object-cover" />
              : <Emblem size={36} className="shrink-0 rounded-full bg-white" />}
            <span className="truncate font-condensed text-lg font-bold uppercase tracking-wide">{shop.name}</span>
          </Link>
          <Link href={`/${shop.slug}`} target="_blank" className="shrink-0 text-sm text-white/70 hover:text-white">Ver página ↗</Link>
        </div>
        <PanelNav items={items} />
        <PoleStripe />
      </header>
      {banner && (
        <Link href={`${base}/recebimentos`}
          className={`block px-4 py-2 text-center text-sm font-medium ${banner.tone === "red" ? "bg-brand-red text-white" : "bg-accent text-accent-foreground"}`}>
          {banner.text} {role === "owner" && <span className="underline">Resolver</span>}
        </Link>
      )}
      <main className="mx-auto max-w-5xl space-y-6 p-4 pb-16">{children}</main>
    </div>
  );
}
