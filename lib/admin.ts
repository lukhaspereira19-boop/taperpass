// Tipos e rótulos do painel do Super Admin
export type PlanMode = "auto" | "avulso" | "clube" | "cortesia";
export type BillingState = "ok" | "warning" | "blocked" | "exempt";

export type AdminShop = {
  id: string; name: string; slug: string; created_at: string; is_active: boolean; trial_ends_at: string; plan_mode: PlanMode;
  club_unlocked: boolean; online_payments_enabled: boolean; billing_state: BillingState;
  platform_billing_status: string | null; fee_percent: number; fee_override_percent: number | null;
  monthly_discount_percent: number | null; monthly_fee_cents: number; active_barbers: number; owner_email: string | null;
  active_customers: number; inactive_customers: number; subscribers: number; revenue_cents: number; taperpass_cents: number;
};
export type AdminTotals = {
  shops: number; active_shops: number; in_trial: number; paying_monthly: number; warning: number; blocked: number;
  club_unlocked: number; subscribers: number; active_barbers: number; active_customers: number; inactive_customers: number;
  revenue_cents: number; taperpass_cents: number; monthly_fees_cents: number; club_fees_cents: number; mrr_monthly_cents: number;
};
export type AdminOverview = { days: number; totals: AdminTotals; shops: AdminShop[] };

export type Metrics = {
  active_customers: number; total_customers: number; appointments: number; services_cents: number; club_cents: number;
  monthly_fee_paid_cents: number; club_fee_paid_cents: number; subscribers: number;
};
export type AdminShopDetail = {
  shop: { id: string; name: string; slug: string; is_active: boolean; created_at: string; trial_ends_at: string; plan_mode: PlanMode;
    club_unlocked_at: string | null; online_payments_enabled: boolean; owner_email: string | null; owner_name: string | null };
  billing: { state: BillingState; status: string | null; paid_until: string | null; has_subscription: boolean; fee_percent: number;
    fee_override_percent: number | null; monthly_discount_percent: number; monthly_fee_cents: number; monthly_fee_full_cents: number;
    active_barbers: number; fee_model: "gestao" | "clube";
    notes: string | null };
  metrics: Metrics; metrics_all_time: Metrics;
  log: { at: string; action: string; details: Record<string, unknown>; by: string | null }[];
};

export const PLAN_LABEL: Record<PlanMode, string> = {
  auto: "Automático", avulso: "Avulso (forçado)", clube: "Clube (manual)", cortesia: "Cortesia",
};
export const PLAN_HELP: Record<PlanMode, string> = {
  auto: "Segue a regra: só gestão (por barbeiro) até 50 clientes ativos; depois clube, com R$ 29,90 por barbeiro (mín. R$ 89,90) + a %.",
  avulso: "Paga a mensalidade de só gestão por barbeiro e o clube fica travado, mesmo passando de 50 ativos.",
  clube: "Libera o clube agora: R$ 29,90 por barbeiro (mínimo R$ 89,90) + a % sobre as assinaturas.",
  cortesia: "Sem mensalidade e sem bloqueio por atraso. O clube segue a regra dos 50 ativos.",
};
export const STATE: Record<BillingState, { label: string; cls: string }> = {
  ok: { label: "Em dia", cls: "bg-brand-blue/10 text-brand-blue dark:text-white" },
  warning: { label: "Atrasada (aviso)", cls: "bg-amber-100 text-amber-800" },
  blocked: { label: "Bloqueada", cls: "bg-brand-red/10 text-brand-red" },
  exempt: { label: "Sem mensalidade", cls: "bg-emerald-100 text-emerald-800" },
};
export const pct = (v: number | null | undefined) =>
  `${Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
export const takeRate = (earned: number, revenue: number) => (revenue > 0 ? (earned / revenue) * 100 : null);
/** % ganha; sem faturamento no período mostra "—" */
export const ratePct = (earned: number, revenue: number) => { const r = takeRate(earned, revenue); return r == null ? "—" : pct(r); };
export const PERIODS = [7, 30, 90, 365] as const;
export const periodOf = (v?: string) => (PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 30;
