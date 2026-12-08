import { redirect } from "next/navigation";
import Link from "next/link";
import { ActivatePaymentsForm } from "@/components/dashboard/activate-payments-form";
import { PlatformPlanForm } from "@/components/dashboard/platform-plan-form";
import { PLATFORM } from "@/lib/platform";
import { toZonedDate } from "@/lib/tz";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { brl, requireMember } from "@/lib/panel";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type FeeInfo = {
  active_customers: number; fee_percent: number; fee_on_single_payments: boolean; online_payments_enabled: boolean;
  platform_monthly_fee_cents: number; platform_monthly_fee_full_cents: number; monthly_discount_percent: number;
  active_barbers: number; fee_model: "gestao" | "clube";
  pricing: { fee_1_barber_cents: number; fee_2_barbers_cents: number; fee_3_barbers_cents: number; fee_extra_barber_cents: number;
    club_fee_per_barber_cents: number; club_fee_min_cents: number; club_unlock_threshold: number; trial_days: number };
  plan_mode: "auto" | "avulso" | "clube" | "cortesia"; fee_is_manual: boolean; trial_ends_at: string; platform_access: boolean;
  platform_billing_state: "ok" | "warning" | "blocked" | "exempt";
  platform_billing_status: "none" | "pending" | "active" | "overdue" | "cancelled"; platform_paid_until: string | null;
  tiers: { name: string; min: number; max: number | null; fee_percent: number }[];
};
const pct = (n: number) => (Number(n) === 0 ? "Grátis" : `${String(Number(n)).replace(".", ",")}%`);

export default async function RecebimentosPage({ params }: { params: { shopId: string } }) {
  const { supabase, shop, role } = await requireMember(params.shopId);
  if (role !== "owner") redirect(`/painel/${shop.id}`);

  const [{ data: fee }, { data: account }, { data: payments }] = await Promise.all([
    supabase.rpc("shop_fee_info", { p_barbershop_id: shop.id }),
    supabase.from("barbershop_billing_accounts").select("asaas_wallet_id, onboarding_status").eq("barbershop_id", shop.id).maybeSingle(),
    supabase.from("payments").select("id, kind, status, amount_cents, fee_percent, net_value_cents, paid_at, created_at")
      .eq("barbershop_id", shop.id).order("created_at", { ascending: false }).limit(20),
  ]);
  const f = fee as FeeInfo;
  const unlocked = !!shop.subscriptions_unlocked_at;
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: shop.timezone });
  const trialDaysLeft = Math.ceil((new Date(f.trial_ends_at).getTime() - Date.now()) / 86_400_000);
  const billingOn = ["pending", "active", "overdue"].includes(f.platform_billing_status);
  const { data: openFee } = await supabase.from("payments").select("id").eq("barbershop_id", shop.id)
    .eq("kind", "saas_fee").in("status", ["pending", "overdue"]).order("due_date").limit(1).maybeSingle();
  const barbersLabel = f.active_barbers <= 1 ? "1 barbeiro ativo" : `${f.active_barbers} barbeiros ativos`;
  const pr = f.pricing;
  const nb = Math.max(f.active_barbers, 1);
  const priceTable = unlocked
    ? [
        { label: "Por barbeiro", value: brl(pr.club_fee_per_barber_cents), current: false },
        { label: "Mínimo/mês", value: brl(pr.club_fee_min_cents), current: nb * pr.club_fee_per_barber_cents <= pr.club_fee_min_cents },
        { label: `Seus ${nb} barbeiro(s)`, value: brl(f.platform_monthly_fee_full_cents), current: true },
        { label: "Taxa do clube", value: pct(f.fee_percent), current: false },
      ]
    : [
        { label: "1 barbeiro", value: brl(pr.fee_1_barber_cents), current: nb === 1 },
        { label: "2 barbeiros", value: brl(pr.fee_2_barbers_cents), current: nb === 2 },
        { label: "3 barbeiros", value: brl(pr.fee_3_barbers_cents), current: nb === 3 },
        { label: "Cada extra", value: `+${brl(pr.fee_extra_barber_cents)}`, current: nb > 3 },
      ];
  const startsToday = toZonedDate(new Date(f.trial_ends_at), shop.timezone) <= toZonedDate(new Date(), shop.timezone);

  const KIND: Record<string, string> = { deposit: "Sinal", appointment: "Serviço", subscription: "Assinatura", saas_fee: "Mensalidade TaperPass" };
  const STATUS: Record<string, string> = { pending: "Aguardando", received: "Recebido", confirmed: "Confirmado", overdue: "Vencido", refunded: "Estornado", cancelled: "Cancelado", failed: "Falhou" };

  return (
    <>
      <PageTitle>Recebimentos</PageTitle>

      {f.platform_billing_state === "blocked" && (
        <p className="rounded-xl border-2 border-brand-red bg-brand-red/10 p-3 text-sm font-medium text-brand-red">
          Agenda online pausada: mensalidade com 7 dias ou mais de atraso. Seus clientes não conseguem agendar.
        </p>
      )}
      {f.platform_billing_state === "warning" && (
        <p className="rounded-xl border-2 border-brand-red p-3 text-sm font-medium text-brand-red">
          Mensalidade em atraso. Com 7 dias de atraso, a agenda online é pausada.
        </p>
      )}

      <Panel title="Plano TaperPass" className="border-brand-ink dark:border-white">
        {f.plan_mode === "cortesia" ? (
          <p className="text-sm"><span className="rounded-full bg-brand-blue px-2 py-0.5 text-xs font-bold uppercase text-white">Cortesia</span>
            {" "}Sua barbearia está isenta da mensalidade TaperPass.</p>
        ) : (
          <>
            <p className="text-sm">
              {unlocked
                ? <><span className="rounded-full bg-brand-blue px-2 py-0.5 text-xs font-bold uppercase text-white">Clube liberado</span>{" "}</>
                : "Agendamento e gestão: "}
              <strong>{brl(f.platform_monthly_fee_cents)}/mês</strong> para {barbersLabel}
              {Number(f.monthly_discount_percent) > 0 && <> <s className="text-muted-foreground">{brl(f.platform_monthly_fee_full_cents)}</s> ({Number(f.monthly_discount_percent).toLocaleString("pt-BR")}% de desconto)</>}
              {unlocked ? ", mais a taxa por faixa sobre as assinaturas do clube." : `, com ${f.pricing.trial_days} dias grátis.`}
            </p>
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {priceTable.map((t) => (
                <div key={t.label} className={cn("rounded-lg border-2 p-2", t.current && "border-brand-blue bg-accent text-accent-foreground")}>
                  <p className="text-xs uppercase tracking-wider text-muted-foreground">{t.label}</p>
                  <p className={cn("font-bold", t.current && "text-brand-blue")}>{t.value}</p>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Conta só barbeiro ativo. {unlocked
                ? `Com o clube liberado vale ${brl(f.pricing.club_fee_per_barber_cents)} por barbeiro, com mínimo de ${brl(f.pricing.club_fee_min_cents)}/mês.`
                : `Ao chegar em ${f.pricing.club_unlock_threshold} clientes ativos o clube é liberado e a mensalidade cai para ${brl(f.pricing.club_fee_per_barber_cents)} por barbeiro (mínimo ${brl(f.pricing.club_fee_min_cents)}), mais a taxa sobre as assinaturas.`}
              {" "}Se você ativar ou desativar um barbeiro, o valor das próximas cobranças é ajustado.
            </p>
            {trialDaysLeft > 0 && <p className="text-sm text-brand-blue">Teste grátis: faltam {trialDaysLeft} dia(s) (até {fmtDate(f.trial_ends_at)}).</p>}
            {billingOn ? (
              <div className="space-y-1 text-sm">
                <p>Status: <strong>{{ pending: "Aguardando 1º pagamento", active: "Em dia", overdue: "Em atraso" }[f.platform_billing_status as "pending"]}</strong>
                  {f.platform_paid_until && ` · pago até ${fmtDate(f.platform_paid_until)}`}</p>
                {openFee && <Link className="font-medium text-brand-blue underline" href={`/painel/${shop.id}/recebimentos/pagamento/${openFee.id}`}>Pagar mensalidade</Link>}
              </div>
            ) : (
              <PlatformPlanForm shopId={shop.id} shopName={shop.name} priceLabel={brl(f.platform_monthly_fee_cents)} startsToday={startsToday} />
            )}
          </>
        )}
      </Panel>

      <Panel title="Taxa do clube">
        <p className="text-sm text-muted-foreground">
          Calculada pelos seus clientes ativos ({f.active_customers} hoje) e descontada automaticamente (split) de cada
          mensalidade{f.fee_on_single_payments ? " e dos pagamentos online avulsos" : " de assinatura paga pelos seus clientes"}.
          Serviço avulso e sinal não têm taxa.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {f.tiers.map((t) => {
            const current = f.active_customers >= t.min && (t.max === null || f.active_customers <= t.max);
            return (
              <div key={t.name} className={cn("rounded-lg border-2 p-3 text-center", current && "border-brand-blue bg-accent text-accent-foreground")}>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{t.max === null ? `Acima de ${t.min - 1}` : `${t.min}–${t.max}`} clientes</p>
                <p className={cn("text-2xl font-bold", current && "text-brand-blue")}>{pct(t.fee_percent)}</p>
                {current && <p className="text-xs font-bold uppercase">Sua faixa</p>}
              </div>
            );
          })}
        </div>
      </Panel>

      {f.online_payments_enabled ? (
        <Panel title="Conta de recebimento">
          <p className="text-sm"><span className="rounded-full bg-brand-blue px-2 py-0.5 text-xs font-bold uppercase text-white">Ativa</span>
            {" "}Pix, cartão, sinal e clube liberados para seus clientes.</p>
          {account?.onboarding_status === "pending_documents" && (
            <p className="text-sm text-muted-foreground">Envie os documentos solicitados pelo Asaas (e-mail de cadastro) para liberar saques.</p>
          )}
        </Panel>
      ) : (
        <Panel title="Ativar pagamentos online">
          <p className="text-sm text-muted-foreground">
            Criamos uma conta Asaas em seu nome para receber Pix e cartão. O valor cai direto nela; a taxa TaperPass é separada automaticamente.
            Sem isso, seus clientes só podem pagar no local.
          </p>
          <ActivatePaymentsForm shopId={shop.id} shopName={shop.name} />
        </Panel>
      )}

      <p className="text-center text-xs text-muted-foreground">{PLATFORM.name} · CNPJ {PLATFORM.cnpj} · {PLATFORM.supportEmail}</p>

      {!!payments?.length && (
        <Panel title="Últimos pagamentos">
          <ul className="divide-y text-sm">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span>{KIND[p.kind] ?? p.kind} · <span className="text-muted-foreground">{STATUS[p.status] ?? p.status}</span></span>
                <span className="text-right">
                  {brl(p.amount_cents)}
                  {p.fee_percent != null && <span className="block text-xs text-muted-foreground">taxa {pct(p.fee_percent)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
