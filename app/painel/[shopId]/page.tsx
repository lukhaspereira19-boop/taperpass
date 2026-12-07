import Link from "next/link";
import { ActiveMeter, Sparkline } from "@/components/dashboard/active-meter";
import { PageTitle, Panel, Stat } from "@/components/dashboard/section";
import { Button } from "@/components/ui/button";
import { brl, isAdmin, requireMember } from "@/lib/panel";

export const dynamic = "force-dynamic";

type Dashboard = {
  active_customers: number; expiring_7d: number; unlock_threshold: number; active_window_days: number;
  subscriptions_unlocked: boolean; today_appointments: number; month_revenue_cents: number;
  history: { date: string; value: number }[];
};

export default async function PanelHome({ params }: { params: { shopId: string } }) {
  const { supabase, shop, role } = await requireMember(params.shopId);
  const { data, error } = await supabase.rpc("shop_dashboard", { p_barbershop_id: shop.id });
  if (error) throw error;
  const d = data as Dashboard;
  const { data: fee } = await supabase.rpc("shop_fee_info", { p_barbershop_id: shop.id });
  const f = fee as { fee_percent: number; online_payments_enabled: boolean } | null;

  return (
    <>
      <PageTitle action={<Button asChild size="sm"><Link href={`/painel/${shop.id}/agenda`}>Agenda de hoje</Link></Button>}>
        Início
      </PageTitle>

      <Panel title="Rumo ao Clube de Assinaturas" className="border-brand-ink dark:border-white">
        <ActiveMeter active={d.active_customers} threshold={d.unlock_threshold} unlocked={d.subscriptions_unlocked}
          expiring={d.expiring_7d} windowDays={d.active_window_days} size="lg" />
        <Sparkline data={d.history} threshold={d.unlock_threshold} />
      </Panel>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Agendamentos hoje" value={d.today_appointments} tone="blue" />
        {isAdmin(role) && <Stat label="Faturado no mês (avulso)" value={brl(d.month_revenue_cents)} />}
        <Stat label="Saem da contagem em 7 dias" value={d.expiring_7d} tone={d.expiring_7d ? "red" : undefined} />
        {isAdmin(role) && f && (
          <Stat label="Taxa sobre assinaturas" value={Number(f.fee_percent) === 0 ? "Grátis" : `${String(f.fee_percent).replace(".", ",").replace(/,00$/, "")}%`} />
        )}
      </div>
    </>
  );
}
