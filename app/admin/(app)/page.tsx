import Link from "next/link";
import { Panel, Stat } from "@/components/dashboard/section";
import { PERIODS, STATE, periodOf, ratePct, type AdminOverview } from "@/lib/admin";
import { brl } from "@/lib/panel";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

export default async function AdminDashboard({ searchParams }: { searchParams: { dias?: string } }) {
  const days = periodOf(searchParams.dias);
  const { data, error } = await createClient().rpc("admin_overview", { p_days: days });
  if (error || !data) return <Panel title="Erro"><p className="text-sm">Não foi possível carregar o painel.</p></Panel>;
  const { totals: t, shops } = data as AdminOverview;
  const attention = shops.filter((s) => s.is_active && (s.billing_state === "warning" || s.billing_state === "blocked"));
  const top = shops.filter((s) => s.revenue_cents > 0).slice(0, 5);
  const now = Date.now();
  const recent = [...shops].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-condensed text-2xl font-bold uppercase tracking-wider">Painel</h1>
          <p className="text-sm text-muted-foreground">Visão geral da plataforma</p>
        </div>
        <nav className="flex gap-1 text-sm" aria-label="Período">
          {PERIODS.map((d) => (
            <Link key={d} href={`/admin?dias=${d}`}
              className={`rounded-md border-2 px-3 py-1 ${d === days ? "border-brand-ink bg-brand-ink text-white" : "bg-background hover:border-brand-blue"}`}>
              {d === 365 ? "12 meses" : `${d} dias`}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Barbearias (ativas)" value={`${t.shops} (${t.active_shops})`} />
        <Stat label="Clientes ativos (60 dias)" value={t.active_customers} tone="blue" />
        <Stat label="Clientes inativos" value={t.inactive_customers} />
        <Stat label="Assinantes de clubes" value={t.subscribers} />
        <Stat label={`Faturamento das barbearias (${days}d)`} value={brl(t.revenue_cents)} />
        <Stat label={`Ganho TaperPass (${days}d)`} value={brl(t.taperpass_cents)} tone="blue" />
        <Stat label="% ganha sobre o faturamento" value={ratePct(t.taperpass_cents, t.revenue_cents)} tone="blue" />
        <Stat label="Mensalidades ativas (por mês)" value={brl(t.mrr_monthly_cents)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Em teste grátis", t.in_trial], ["Pagando mensalidade", t.paying_monthly], ["Clube liberado", t.club_unlocked],
          ["Em atraso", t.warning], ["Bloqueadas", t.blocked], ["Desativadas", t.shops - t.active_shops],
        ].map(([label, v]) => (
          <div key={label} className="rounded-xl border-2 bg-background px-3 py-2">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg font-bold">{v}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Ganho TaperPass = mensalidades {brl(t.monthly_fees_cents)} + taxa do clube {brl(t.club_fees_cents)} no período.
      </p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Precisam de atenção">
          {attention.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma barbearia em atraso ou bloqueada.</p> : (
            <ul className="divide-y text-sm">
              {attention.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/admin/barbearias/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE[s.billing_state].cls}`}>{STATE[s.billing_state].label}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={`Maior faturamento (${days}d)`}>
          {top.length === 0 ? <p className="text-sm text-muted-foreground">Ainda sem faturamento no período.</p> : (
            <ul className="divide-y text-sm">
              {top.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/admin/barbearias/${s.id}?dias=${days}`} className="font-medium hover:underline">{s.name}</Link>
                  <span>{brl(s.revenue_cents)} · <span className="text-brand-blue">{brl(s.taperpass_cents)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Novas barbearias" className="lg:col-span-2">
          {recent.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma barbearia cadastrada ainda.</p> : (
            <ul className="divide-y text-sm">
              {recent.map((s) => {
                const trialDays = Math.ceil((new Date(s.trial_ends_at).getTime() - now) / 86_400_000);
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><Link href={`/admin/barbearias/${s.id}`} className="font-medium hover:underline">{s.name}</Link>
                      <span className="text-muted-foreground"> · {s.owner_email ?? "sem dono"}</span></span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(s.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                      {trialDays > 0 && s.billing_state !== "exempt" ? ` · teste: ${trialDays} dias` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <Link href="/admin/barbearias" className="inline-block text-sm font-medium text-brand-blue underline">Ver todas as barbearias →</Link>
        </Panel>
      </div>
    </>
  );
}
