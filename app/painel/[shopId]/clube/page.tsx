import { ActiveMeter } from "@/components/dashboard/active-meter";
import { PlanForm, type PlanRow } from "@/components/dashboard/plan-form";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { brl, requireAdmin } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function ClubePage({ params }: { params: { shopId: string } }) {
  const { supabase, shop } = await requireAdmin(params.shopId);
  const { data: dash } = await supabase.rpc("shop_dashboard", { p_barbershop_id: shop.id });
  const d = dash as { active_customers: number; unlock_threshold: number; subscriptions_unlocked: boolean; expiring_7d: number; active_window_days: number };

  if (!d.subscriptions_unlocked) {
    return (
      <>
        <PageTitle>Clube de assinaturas</PageTitle>
        <Panel className="border-brand-ink text-center dark:border-white">
          <p className="text-5xl">🔒</p>
          <p className="font-condensed text-lg font-bold uppercase tracking-wider">Módulo bloqueado</p>
          <ActiveMeter active={d.active_customers} threshold={d.unlock_threshold} unlocked={false}
            expiring={d.expiring_7d} windowDays={d.active_window_days} size="lg" />
          <ul className="space-y-1 text-left text-sm text-muted-foreground">
            <li>• Cliente ativo = pelo menos 1 atendimento pago ou concluído nos últimos {d.active_window_days} dias.</li>
            <li>• Marque “Concluir” na agenda após cada atendimento para contar.</li>
            <li>• Ao chegar em {d.unlock_threshold}, o clube é liberado na hora e não volta a bloquear.</li>
          </ul>
        </Panel>
      </>
    );
  }

  const [{ data: plans }, { data: services }, { count: subscribers }] = await Promise.all([
    supabase.from("subscription_plans").select("id, name, description, price_cents, uses_per_cycle, is_active, plan_services(service_id)")
      .eq("barbershop_id", shop.id).order("price_cents"),
    supabase.from("services").select("id, name").eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order"),
    supabase.from("customer_subscriptions").select("id", { count: "exact", head: true }).eq("barbershop_id", shop.id).eq("status", "active"),
  ]);

  return (
    <>
      <PageTitle>Clube de assinaturas</PageTitle>
      <div className="flex items-center gap-3 rounded-xl border-2 border-brand-blue bg-accent p-3 text-accent-foreground">
        <span className="rounded-full bg-brand-blue px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">Liberado</span>
        <span className="text-sm">{subscribers ?? 0} assinante(s) ativo(s)</span>
      </div>
      <Panel title="Novo plano"><PlanForm shopId={shop.id} services={services ?? []} /></Panel>
      {(plans as PlanRow[] | null)?.map((p) => (
        <details key={p.id} className="overflow-hidden rounded-xl border-2 border-brand-ink dark:border-white">
          <div className="h-1.5 bg-barber-pole" />
          <summary className="flex cursor-pointer list-none items-center justify-between p-4">
            <span className={p.is_active ? "font-condensed font-bold uppercase tracking-wide" : "text-muted-foreground line-through"}>{p.name}</span>
            <span className="font-semibold text-brand-red">{brl(p.price_cents)}<small className="text-xs text-muted-foreground">/mês</small></span>
          </summary>
          <div className="border-t p-4"><PlanForm shopId={shop.id} services={services ?? []} plan={p} /></div>
        </details>
      ))}
    </>
  );
}
