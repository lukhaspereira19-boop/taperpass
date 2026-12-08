import Link from "next/link";
import { MonthPicker } from "@/components/dashboard/month-picker";
import { PageTitle, Panel, Stat } from "@/components/dashboard/section";
import { brl, isAdmin, requireMember } from "@/lib/panel";
import { EXPENSE_CATEGORIES, monthOf, shopMonthMetrics } from "@/lib/shop-metrics";
import { toZonedDate } from "@/lib/tz";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const h = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h`;

function Bar({ value, max, tone = "blue" }: { value: number; max: number; tone?: "blue" | "red" | "ink" }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full", tone === "blue" && "bg-brand-blue", tone === "red" && "bg-brand-red", tone === "ink" && "bg-brand-ink dark:bg-white")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default async function DesempenhoPage({ params, searchParams }: { params: { shopId: string }; searchParams: { mes?: string } }) {
  const { shop, role, myBarberId } = await requireMember(params.shopId);
  const admin = isAdmin(role);
  const month = monthOf(searchParams.mes, shop.timezone);
  const isCurrent = month.ym === toZonedDate(new Date(), shop.timezone).slice(0, 7);
  const m = await shopMonthMetrics(shop.id, shop.timezone, month, admin ? null : (myBarberId ?? "00000000-0000-0000-0000-000000000000"));
  const t = m.totals;
  const base = `/painel/${shop.id}/desempenho`;
  const maxRevenue = Math.max(0, ...m.perBarber.map((b) => b.revenue));
  const barbers = m.perBarber.filter((b) => b.active || b.booked_count > 0).sort((a, b) => b.revenue - a.revenue || b.appointments - a.appointments);

  return (
    <>
      <PageTitle action={<MonthPicker base={base} prev={month.prev} next={month.nextYm} label={month.label} isCurrent={isCurrent} />}>
        {admin ? "Painel de dados" : "Meu desempenho"}
      </PageTitle>

      {admin ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Faturamento bruto" value={brl(t.gross)} tone="blue" />
            <Stat label="Despesas" value={brl(t.expenses)} tone={t.expenses ? "red" : undefined} />
            <Stat label="Lucro líquido" value={brl(t.net)} tone={t.net < 0 ? "red" : "blue"} />
            <Stat label="Margem" value={t.gross ? `${Math.round((t.net / t.gross) * 100)}%` : "-"} />
            <Stat label="Atendimentos concluídos" value={t.appointments} />
            <Stat label="Ticket médio" value={t.ticket ? brl(t.ticket) : "-"} />
            <Stat label="Clientes atendidos" value={t.clients} />
            <Stat label="Ocupação da agenda" value={`${t.occupancy}%`} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="De onde veio o dinheiro">
              <ul className="space-y-3 text-sm">
                <li className="space-y-1"><div className="flex justify-between"><span>Serviços avulsos</span><b>{brl(t.servicesRevenue)}</b></div><Bar value={t.servicesRevenue} max={t.gross} /></li>
                <li className="space-y-1"><div className="flex justify-between"><span>Clube de assinaturas</span><b>{brl(t.clubRevenue)}</b></div><Bar value={t.clubRevenue} max={t.gross} tone="ink" /></li>
              </ul>
            </Panel>
            <Panel title="Para onde foi">
              {Object.keys(m.byCategory).length === 0
                ? <p className="text-sm text-muted-foreground">Nenhuma despesa neste mês. <Link className="text-brand-blue underline" href={`/painel/${shop.id}/configuracoes#despesas`}>Cadastrar despesas</Link></p>
                : (
                  <ul className="space-y-3 text-sm">
                    {Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                      <li key={k} className="space-y-1"><div className="flex justify-between"><span>{EXPENSE_CATEGORIES[k] ?? k}</span><b>{brl(v)}</b></div><Bar value={v} max={t.expenses} tone="red" /></li>
                    ))}
                  </ul>
                )}
            </Panel>
          </div>
        </>
      ) : null}

      <Panel title={admin ? "Produtividade e receita por barbeiro" : "Meus números"}>
        {barbers.length === 0 && <p className="text-sm text-muted-foreground">Nenhum barbeiro ativo.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {barbers.map((b) => (
            <div key={b.id} className="space-y-3 rounded-xl border-2 p-4">
              <div className="flex items-center gap-3">
                <img src={b.photo ?? "/brand/taperpass-emblem-256.png"} alt="" className="h-10 w-10 rounded-full bg-muted object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-condensed text-lg font-bold uppercase tracking-wide">{b.name}</p>
                  <p className="text-xs text-muted-foreground">Carga semanal: {h(b.weekly)}{!b.active && " · inativo"}</p>
                </div>
                <p className="text-right"><span className="block text-lg font-bold">{brl(b.revenue)}</span><span className="text-xs text-muted-foreground">receita</span></p>
              </div>
              {admin && <Bar value={b.revenue} max={maxRevenue} />}
              <dl className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Atendimentos</dt><dd className="text-base font-bold">{b.appointments}</dd></div>
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Ticket médio</dt><dd className="text-base font-bold">{b.ticket ? brl(b.ticket) : "-"}</dd></div>
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Clientes</dt><dd className="text-base font-bold">{b.clients}</dd></div>
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Horas previstas</dt><dd className="text-base font-bold">{h(b.scheduled)}</dd></div>
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Horas atendidas</dt><dd className="text-base font-bold">{h(b.worked)}</dd></div>
                <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Faltas</dt><dd className={cn("text-base font-bold", b.no_show && "text-brand-red")}>{b.no_show}</dd></div>
              </dl>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between"><span className="text-muted-foreground">Ocupação da agenda</span><b>{b.occupancy}%</b></div>
                <Bar value={b.occupancy} max={100} tone="ink" />
              </div>
              {b.club_appointments > 0 && <p className="text-xs text-muted-foreground">{b.club_appointments} atendimento(s) pelo clube de assinaturas.</p>}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Horas previstas vêm dos horários de trabalho de cada barbeiro. Ocupação = horas agendadas ÷ horas previstas.
          Receita conta serviços concluídos ou pagos (atendimentos do clube entram no total do clube).
        </p>
      </Panel>
    </>
  );
}
