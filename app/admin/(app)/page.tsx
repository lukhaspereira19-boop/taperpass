import Link from "next/link";
import { Panel, Stat } from "@/components/dashboard/section";
import { PERIODS, PLAN_LABEL, STATE, pct, periodOf, ratePct, type AdminOverview, type BillingState, type PlanMode } from "@/lib/admin";
import { brl } from "@/lib/panel";
import { createClient } from "@/lib/supabase/server";
import { toggleShopActive } from "./actions";

type Search = { dias?: string; plano?: string; estado?: string; q?: string };

export default async function AdminHome({ searchParams }: { searchParams: Search }) {
  const days = periodOf(searchParams.dias);
  const { data, error } = await createClient().rpc("admin_overview", { p_days: days });
  if (error || !data) return <Panel title="Erro"><p className="text-sm">Não foi possível carregar a visão geral.</p></Panel>;
  const { totals: t, shops: all } = data as AdminOverview;

  const q = (searchParams.q ?? "").trim().toLowerCase();
  const shops = all.filter((s) =>
    (!searchParams.plano || s.plan_mode === searchParams.plano) &&
    (!searchParams.estado || (searchParams.estado === "inativa" ? !s.is_active : s.billing_state === searchParams.estado)) &&
    (!q || s.name.toLowerCase().includes(q) || s.slug.includes(q) || (s.owner_email ?? "").toLowerCase().includes(q)));
  const now = Date.now();
  const link = (p: Partial<Search>) => {
    const sp = new URLSearchParams(Object.entries({ ...searchParams, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/admin?${sp}`;
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-condensed text-xl font-bold uppercase tracking-wider">Gestão das barbearias</h1>
        <nav className="flex gap-1 text-sm" aria-label="Período">
          {PERIODS.map((d) => (
            <Link key={d} href={link({ dias: String(d) })}
              className={`rounded-md border-2 px-3 py-1 ${d === days ? "border-brand-ink bg-brand-ink text-white dark:border-white dark:bg-white dark:text-brand-ink" : "hover:border-brand-blue"}`}>
              {d === 365 ? "12 meses" : `${d} dias`}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Barbearias (ativas)" value={`${t.shops} (${t.active_shops})`} />
        <Stat label="Clientes ativos (60 dias)" value={t.active_customers} tone="blue" />
        <Stat label="Clientes inativos" value={t.inactive_customers} />
        <Stat label="Assinantes de clubes" value={t.subscribers} />
        <Stat label={`Faturamento das barbearias (${days}d)`} value={brl(t.revenue_cents)} />
        <Stat label={`Ganho TaperPass (${days}d)`} value={brl(t.taperpass_cents)} tone="blue" />
        <Stat label="% ganha sobre o faturamento" value={ratePct(t.taperpass_cents, t.revenue_cents)} tone="blue" />
        <Stat label="Mensalidades ativas (por mês)" value={brl(t.mrr_monthly_cents)} />
      </div>
      <p className="text-xs text-muted-foreground">
        Ganho TaperPass = mensalidades por barbeiro {brl(t.monthly_fees_cents)} + taxa do clube {brl(t.club_fees_cents)}.
        {" "}Em teste: {t.in_trial} · Pagando mensalidade: {t.paying_monthly} · Clube liberado: {t.club_unlocked} · Barbeiros ativos: {t.active_barbers} ·
        {" "}<span className="text-amber-700">Em atraso: {t.warning}</span> · <span className="text-brand-red">Bloqueadas: {t.blocked}</span>
      </p>

      <Panel title="Barbearias">
        <form className="flex flex-wrap items-end gap-2 text-sm" action="/admin">
          <input type="hidden" name="dias" value={days} />
          <input name="q" defaultValue={searchParams.q} placeholder="Buscar nome, endereço ou e-mail"
            className="h-9 min-w-48 flex-1 rounded-md border border-input bg-background px-3" />
          <select name="plano" defaultValue={searchParams.plano ?? ""} className="h-9 rounded-md border border-input bg-background px-2">
            <option value="">Todos os planos</option>
            {(Object.keys(PLAN_LABEL) as PlanMode[]).map((m) => <option key={m} value={m}>{PLAN_LABEL[m]}</option>)}
          </select>
          <select name="estado" defaultValue={searchParams.estado ?? ""} className="h-9 rounded-md border border-input bg-background px-2">
            <option value="">Toda cobrança</option>
            {(Object.keys(STATE) as BillingState[]).map((s) => <option key={s} value={s}>{STATE[s].label}</option>)}
            <option value="inativa">Desativadas</option>
          </select>
          <button className="h-9 rounded-md bg-brand-ink px-4 text-white dark:bg-white dark:text-brand-ink">Filtrar</button>
        </form>

        {shops.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma barbearia encontrada.</p> : (
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="p-2">Barbearia</th><th className="p-2">Plano</th><th className="p-2">Cobrança</th>
                  <th className="p-2 text-right">Ativos</th><th className="p-2 text-right">Inativos</th>
                  <th className="p-2 text-right">Faturamento</th><th className="p-2 text-right">Ganho TaperPass</th>
                  <th className="p-2 text-right">% ganha</th><th className="p-2 text-right">Taxa clube</th><th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {shops.map((s) => {
                  const trial = s.billing_state !== "exempt" && new Date(s.trial_ends_at).getTime() > now;
                  const st = STATE[s.billing_state];
                  return (
                    <tr key={s.id} className="border-t align-top">
                      <td className="p-2">
                        <Link href={`/admin/barbearias/${s.id}?dias=${days}`} className="font-medium hover:underline">{s.name}</Link>
                        <span className="block text-xs text-muted-foreground">/{s.slug} · {s.owner_email ?? "sem dono"}</span>
                        {!s.is_active && <span className="text-xs font-bold text-brand-red">DESATIVADA</span>}
                      </td>
                      <td className="p-2">
                        {s.plan_mode === "cortesia" ? "Cortesia" : `${s.club_unlocked ? "Clube" : "Gestão"} ${brl(s.monthly_fee_cents)}`}
                        <span className="block text-xs text-muted-foreground">{s.active_barbers} barbeiro(s) ativo(s){trial && " · teste grátis"}</span>
                        {s.plan_mode !== "auto" && <span className="block text-xs text-brand-blue dark:text-white">{PLAN_LABEL[s.plan_mode]}</span>}
                        {Number(s.monthly_discount_percent) > 0 && s.billing_state !== "exempt" && <span className="block text-xs text-emerald-700">−{pct(s.monthly_discount_percent)} na mensalidade</span>}
                      </td>
                      <td className="p-2"><span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span></td>
                      <td className="p-2 text-right">{s.active_customers}</td>
                      <td className="p-2 text-right">{s.inactive_customers}</td>
                      <td className="p-2 text-right">{brl(s.revenue_cents)}</td>
                      <td className="p-2 text-right font-medium">{brl(s.taperpass_cents)}</td>
                      <td className="p-2 text-right">{ratePct(s.taperpass_cents, s.revenue_cents)}</td>
                      <td className="p-2 text-right">{pct(s.fee_percent)}{s.fee_override_percent != null && <span className="block text-xs text-brand-blue dark:text-white">manual</span>}</td>
                      <td className="space-y-1 p-2 text-right">
                        <Link href={`/admin/barbearias/${s.id}?dias=${days}`} className="block whitespace-nowrap rounded-md bg-brand-blue px-3 py-1 text-xs font-medium text-white">Gerenciar</Link>
                        <form action={toggleShopActive}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="active" value={String(!s.is_active)} />
                          <button className="text-xs underline">{s.is_active ? "Desativar" : "Reativar"}</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
