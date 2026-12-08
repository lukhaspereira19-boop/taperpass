import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/dashboard/action-form";
import { Panel, Stat } from "@/components/dashboard/section";
import { PERIODS, PLAN_HELP, PLAN_LABEL, STATE, pct, periodOf, ratePct, type AdminShopDetail, type PlanMode } from "@/lib/admin";
import { brl } from "@/lib/panel";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";
import { setMonthlyDiscount, setShopFee, setShopNotes, setShopPlan, setTrialEnd, toggleShopActive } from "../../actions";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");
const ACTION: Record<string, string> = {
  plan: "Plano", fee: "Taxa do clube", discount: "Desconto na mensalidade", trial: "Teste grátis",
  deactivated: "Barbearia desativada", reactivated: "Barbearia reativada",
};
function describe(action: string, d: Record<string, unknown>) {
  const v = (x: unknown) =>
    x == null ? (action === "fee" ? "tabela" : "—")
    : action === "plan" ? PLAN_LABEL[x as PlanMode] ?? String(x)
    : action === "trial" ? fmt(String(x))
    : pct(Number(x));
  return "from" in d || "to" in d ? `${v(d.from)} → ${v(d.to)}` : "";
}

export default async function AdminShopPage({ params, searchParams }: { params: { id: string }; searchParams: { dias?: string } }) {
  const days = periodOf(searchParams.dias);
  const { data, error } = await createClient().rpc("admin_shop_detail", { p_barbershop_id: params.id, p_days: days });
  if (error || !data) notFound();
  const { shop, billing: b, metrics: m, metrics_all_time: all, log } = data as AdminShopDetail;
  const revenue = m.services_cents + m.club_cents;
  const earned = m.monthly_fee_paid_cents + m.club_fee_paid_cents;
  const st = STATE[b.state];
  const trialLeft = Math.ceil((new Date(shop.trial_ends_at).getTime() - Date.now()) / 86_400_000);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/admin/barbearias?dias=${days}`} className="text-xs text-muted-foreground underline">← Todas as barbearias</Link>
          <h1 className="font-condensed text-2xl font-bold uppercase tracking-wider">{shop.name}</h1>
          <p className="text-sm text-muted-foreground">/{shop.slug} · {shop.owner_name ?? "Dono"} · {shop.owner_email} · desde {fmt(shop.created_at)}</p>
          <p className="mt-1 flex flex-wrap gap-2 text-xs">
            <span className={`rounded px-2 py-0.5 font-medium ${st.cls}`}>{st.label}</span>
            <span className="rounded bg-muted px-2 py-0.5">{PLAN_LABEL[shop.plan_mode]}</span>
            {shop.club_unlocked_at && <span className="rounded bg-brand-blue px-2 py-0.5 text-white">Clube liberado em {fmt(shop.club_unlocked_at)}</span>}
            {!shop.online_payments_enabled && <span className="rounded bg-muted px-2 py-0.5">Sem recebimento online</span>}
            {!shop.is_active && <span className="rounded bg-brand-red px-2 py-0.5 text-white">Desativada</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/painel/${shop.id}`} className="rounded-md border-2 px-3 py-1.5 hover:border-brand-blue">Abrir painel da barbearia</Link>
          <Link href={`/${shop.slug}`} className="rounded-md border-2 px-3 py-1.5 hover:border-brand-blue">Página pública ↗</Link>
          <form action={toggleShopActive}>
            <input type="hidden" name="id" value={shop.id} />
            <input type="hidden" name="active" value={String(!shop.is_active)} />
            <button className={`rounded-md px-3 py-1.5 text-white ${shop.is_active ? "bg-brand-red" : "bg-brand-blue"}`}>{shop.is_active ? "Desativar" : "Reativar"}</button>
          </form>
        </div>
      </div>

      <nav className="flex gap-1 text-sm" aria-label="Período">
        {PERIODS.map((d) => (
          <Link key={d} href={`/admin/barbearias/${shop.id}?dias=${d}`}
            className={`rounded-md border-2 px-3 py-1 ${d === days ? "border-brand-ink bg-brand-ink text-white dark:border-white dark:bg-white dark:text-brand-ink" : "hover:border-brand-blue"}`}>
            {d === 365 ? "12 meses" : `${d} dias`}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Clientes ativos (60 dias)" value={m.active_customers} tone="blue" />
        <Stat label="Clientes inativos" value={m.total_customers - m.active_customers} />
        <Stat label="Assinantes do clube" value={m.subscribers} />
        <Stat label={`Atendimentos (${days}d)`} value={m.appointments} />
        <Stat label={`Faturamento (${days}d)`} value={brl(revenue)} />
        <Stat label={`Ganho TaperPass (${days}d)`} value={brl(earned)} tone="blue" />
        <Stat label="% ganha" value={ratePct(earned, revenue)} tone="blue" />
        <Stat label="Ganho TaperPass (total)" value={brl(all.monthly_fee_paid_cents + all.club_fee_paid_cents)} />
      </div>
      <p className="text-xs text-muted-foreground">
        Faturamento = serviços {brl(m.services_cents)} + mensalidades do clube {brl(m.club_cents)}.
        {" "}Ganho = mensalidade {brl(m.monthly_fee_paid_cents)} + taxa do clube {brl(m.club_fee_paid_cents)}.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Plano">
          <ActionForm action={setShopPlan}>
            <input type="hidden" name="shopId" value={shop.id} />
            <SelectField label="Plano da barbearia" name="plan_mode" defaultValue={shop.plan_mode}>
              {(Object.keys(PLAN_LABEL) as PlanMode[]).map((k) => <option key={k} value={k}>{PLAN_LABEL[k]}</option>)}
            </SelectField>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {(Object.keys(PLAN_HELP) as PlanMode[]).map((k) => <li key={k}><strong>{PLAN_LABEL[k]}:</strong> {PLAN_HELP[k]}</li>)}
            </ul>
            {shop.club_unlocked_at && m.subscribers > 0 && (
              <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
                Ao forçar Avulso, as {m.subscribers} assinatura(s) atuais continuam, mas o clube para de vender novas.
              </p>
            )}
            <SubmitButton>Salvar plano</SubmitButton>
          </ActionForm>
        </Panel>

        <Panel title="Taxa do clube">
          <p className="text-sm">Taxa atual: <strong>{pct(b.fee_percent)}</strong> {b.fee_override_percent != null ? "(manual)" : "(tabela por faixa)"}</p>
          <ActionForm action={setShopFee}>
            <input type="hidden" name="shopId" value={shop.id} />
            <Field label="Taxa manual (%)" name="fee_percent" inputMode="decimal" placeholder="ex.: 3,5"
              defaultValue={b.fee_override_percent != null ? String(b.fee_override_percent).replace(".", ",") : ""}
              hint="Vale para as assinaturas do clube. Deixe vazio para voltar à tabela (0–50 grátis, 51–100 5%, 101–150 3,5%, 150+ 2,5%)." />
            <SubmitButton>Salvar taxa</SubmitButton>
          </ActionForm>
        </Panel>

        <Panel title="Desconto na mensalidade">
          <p className="text-sm">
            Mensalidade: <strong>{brl(b.monthly_fee_cents)}</strong>
            {b.monthly_discount_percent > 0 && <> <s className="text-muted-foreground">{brl(b.monthly_fee_full_cents)}</s></>}
            {b.state === "exempt" && <span className="text-muted-foreground"> · hoje sem cobrança (cortesia)</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {b.active_barbers} barbeiro(s) ativo(s) ·{" "}
            {b.fee_model === "clube"
              ? "clube liberado: R$ 29,90 por barbeiro (mínimo R$ 89,90) + taxa do clube"
              : "só gestão: 1 = R$ 89,90 · 2 = R$ 139,90 · 3 = R$ 199,90 · +R$ 42,90 por barbeiro acima de 3"}
          </p>
          <ActionForm action={setMonthlyDiscount}>
            <input type="hidden" name="shopId" value={shop.id} />
            <Field label="Desconto (%)" name="discount_percent" inputMode="decimal" defaultValue={String(b.monthly_discount_percent ?? 0).replace(".", ",")}
              hint="De 0 a 90%. Para isentar totalmente, use o plano Cortesia. Se a mensalidade já existe no Asaas, o valor é atualizado lá." />
            <SubmitButton>Salvar desconto</SubmitButton>
          </ActionForm>
        </Panel>

        <Panel title="Cobrança e teste grátis">
          <ul className="space-y-1 text-sm">
            <li>Mensalidade no Asaas: <strong>{b.has_subscription ? ({ pending: "aguardando 1º pagamento", active: "ativa", overdue: "em atraso", cancelled: "cancelada" } as Record<string, string>)[b.status ?? ""] ?? b.status : "não ativada"}</strong></li>
            <li>Pago até: <strong>{fmt(b.paid_until)}</strong></li>
            <li>Teste grátis até: <strong>{fmt(shop.trial_ends_at)}</strong>{trialLeft > 0 && ` (faltam ${trialLeft} dias)`}</li>
          </ul>
          <ActionForm action={setTrialEnd}>
            <input type="hidden" name="shopId" value={shop.id} />
            <Field label="Estender teste grátis até" name="trial_ends_at" type="date" required
              defaultValue={new Date(shop.trial_ends_at).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })} />
            <SubmitButton>Salvar data</SubmitButton>
          </ActionForm>
        </Panel>
      </div>

      <Panel title="Observações internas">
        <ActionForm action={setShopNotes}>
          <input type="hidden" name="shopId" value={shop.id} />
          <textarea name="notes" defaultValue={b.notes ?? ""} rows={3} maxLength={2000} placeholder="Só o Super Admin vê."
            className="w-full rounded-md border border-input bg-background p-3 text-sm" />
          <SubmitButton variant="outline">Salvar observações</SubmitButton>
        </ActionForm>
      </Panel>

      <Panel title="Histórico de alterações">
        {log.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma alteração manual ainda.</p> : (
          <ul className="divide-y text-sm">
            {log.map((l, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span><strong>{ACTION[l.action] ?? l.action}</strong> {describe(l.action, l.details)}</span>
                <span className="text-xs text-muted-foreground">
                  {new Date(l.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} · {l.by ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
