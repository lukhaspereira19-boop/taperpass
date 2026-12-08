import Link from "next/link";
import { CalendarDays, CalendarSync, Scissors, Settings } from "lucide-react";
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
  const { supabase, shop, role, myBarberId } = await requireMember(params.shopId);
  const { data, error } = await supabase.rpc("shop_dashboard", { p_barbershop_id: shop.id });
  if (error) throw error;
  const d = data as Dashboard;
  const { data: fee } = await supabase.rpc("shop_fee_info", { p_barbershop_id: shop.id });
  const f = fee as { fee_percent: number; online_payments_enabled: boolean } | null;

  let nextQ = supabase.from("appointments")
    .select("id, starts_at, status, services(name), barbers(display_name), profiles(full_name)")
    .eq("barbershop_id", shop.id).in("status", ["pending_payment", "confirmed"])
    .gte("starts_at", new Date().toISOString()).order("starts_at").limit(6);
  if (!isAdmin(role) && myBarberId) nextQ = nextQ.eq("barber_id", myBarberId);
  const { data: upcoming } = await nextQ;
  type Up = { id: string; starts_at: string; status: string; services: { name: string } | null; barbers: { display_name: string } | null; profiles: { full_name: string | null } | null };
  const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: shop.timezone, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const base = `/painel/${shop.id}`;
  const shortcuts = [
    { href: `${base}/agenda`, label: "Agenda", icon: CalendarDays },
    ...(isAdmin(role) ? [{ href: `${base}/servicos`, label: "Serviços", icon: Scissors }] : []),
    { href: `${base}/google-agenda`, label: "Google Agenda", icon: CalendarSync },
    ...(isAdmin(role) ? [{ href: `${base}/configuracoes`, label: "Configurações", icon: Settings }] : []),
  ];

  return (
    <>
      <PageTitle action={<Button asChild size="sm"><Link href={`${base}/agenda`}>Agenda de hoje</Link></Button>}>
        Início
      </PageTitle>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Agendamentos hoje" value={d.today_appointments} tone="blue" />
        {isAdmin(role) && <Stat label="Faturado no mês (avulso)" value={brl(d.month_revenue_cents)} />}
        <Stat label="Clientes ativos" value={d.active_customers} />
        <Stat label="Saem da contagem em 7 dias" value={d.expiring_7d} tone={d.expiring_7d ? "red" : undefined} />
        {isAdmin(role) && f && (
          <Stat label="Taxa sobre assinaturas" value={Number(f.fee_percent) === 0 ? "Grátis" : `${String(f.fee_percent).replace(".", ",").replace(/,00$/, "")}%`} />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="Próximos atendimentos">
          {(upcoming ?? []).length === 0
            ? <p className="text-sm text-muted-foreground">Nenhum horário marcado daqui para frente.</p>
            : (
              <ul className="divide-y">
                {((upcoming ?? []) as unknown as Up[]).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{a.profiles?.full_name ?? "Cliente"} · {a.services?.name}</p>
                      <p className="text-xs text-muted-foreground">{a.barbers?.display_name}{a.status === "pending_payment" && " · aguardando pagamento"}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-medium capitalize">{when(a.starts_at)}</span>
                  </li>
                ))}
              </ul>
            )}
        </Panel>
        <Panel title="Atalhos">
          <div className="grid grid-cols-2 gap-2">
            {shortcuts.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} className="flex flex-col items-start gap-2 rounded-lg border-2 p-3 text-sm font-medium transition hover:border-brand-blue">
                <Icon className="h-5 w-5 text-brand-blue dark:text-white" aria-hidden />{label}
              </Link>
            ))}
          </div>
        </Panel>
      </div>

      <Panel title="Rumo ao Clube de Assinaturas" className="border-brand-ink dark:border-white">
        <ActiveMeter active={d.active_customers} threshold={d.unlock_threshold} unlocked={d.subscriptions_unlocked}
          expiring={d.expiring_7d} windowDays={d.active_window_days} size="lg" />
        <Sparkline data={d.history} threshold={d.unlock_threshold} />
      </Panel>
    </>
  );
}
