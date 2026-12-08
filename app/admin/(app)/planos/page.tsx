import Link from "next/link";
import { Panel } from "@/components/dashboard/section";
import { PlatformSettingsForm, TiersForm, type Settings, type Tier } from "@/components/admin/plans-forms";
import { PLAN_LABEL, pct, type AdminOverview } from "@/lib/admin";
import { brl } from "@/lib/panel";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

export default async function PlansPage() {
  const db = createAdminClient();
  const [{ data: s }, { data: tiers }, { data: ov }] = await Promise.all([
    db.from("platform_settings").select("fee_1_barber_cents, fee_2_barbers_cents, fee_3_barbers_cents, fee_extra_barber_cents, club_fee_per_barber_cents, club_fee_min_cents, subscription_unlock_threshold, active_window_days, warn_days, grace_days, fee_on_single_payments").single(),
    db.from("saas_pricing_tiers").select("name, min_active, max_active, fee_percent").order("min_active"),
    createClient().rpc("admin_overview", { p_days: 30 }),
  ]);
  const deals = ((ov as AdminOverview | null)?.shops ?? []).filter((x) =>
    x.fee_override_percent != null || Number(x.monthly_discount_percent) > 0 || x.plan_mode !== "auto");

  return (
    <>
      <div>
        <h1 className="font-condensed text-2xl font-bold uppercase tracking-wider">Planos e taxas</h1>
        <p className="text-sm text-muted-foreground">Regras gerais de cobrança e as negociações feitas com cada barbearia.</p>
      </div>

      <Panel title="Regras gerais">
        {s ? <PlatformSettingsForm s={s as Settings} /> : <p className="text-sm">Não foi possível carregar.</p>}
      </Panel>

      <Panel title="Taxa do clube por faixa de clientes ativos">
        <p className="text-sm text-muted-foreground">Porcentagem que a TaperPass recebe sobre as assinaturas do clube de cada barbearia.</p>
        <TiersForm tiers={(tiers ?? []) as Tier[]} />
      </Panel>

      <Panel title="Negociações por barbearia">
        <p className="text-sm text-muted-foreground">
          Para negociar com uma barbearia (plano manual, taxa própria, desconto na mensalidade ou mais dias de teste),
          abra a barbearia em <Link href="/admin/barbearias" className="underline">Barbearias</Link>.
        </p>
        {deals.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma negociação ativa.</p> : (
          <ul className="divide-y text-sm">
            {deals.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/admin/barbearias/${d.id}`} className="font-medium hover:underline">{d.name}</Link>
                <span className="text-xs text-muted-foreground">
                  {[d.plan_mode !== "auto" && PLAN_LABEL[d.plan_mode],
                    d.fee_override_percent != null && `taxa ${pct(d.fee_override_percent)}`,
                    Number(d.monthly_discount_percent) > 0 && `−${pct(d.monthly_discount_percent)} → ${brl(d.monthly_fee_cents)}/mês`,
                  ].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
