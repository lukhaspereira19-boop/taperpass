import { Trash2 } from "lucide-react";
import { ExpenseForm } from "@/components/dashboard/expense-form";
import { ImageUpload } from "@/components/dashboard/image-upload";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { brl, requireAdmin } from "@/lib/panel";
import { EXPENSE_CATEGORIES } from "@/lib/shop-metrics";
import { toZonedDate } from "@/lib/tz";
import { endExpense } from "./actions";

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage({ params }: { params: { shopId: string } }) {
  const { shop, supabase } = await requireAdmin(params.shopId);
  const today = toZonedDate(new Date(), shop.timezone);
  const { data: expenses } = await supabase.from("shop_expenses")
    .select("id, description, category, amount_cents, recurrence, starts_on, ends_on")
    .eq("barbershop_id", shop.id).order("recurrence").order("starts_on", { ascending: false }).limit(200);
  const current = (expenses ?? []).filter((e) => e.recurrence === "monthly" ? !e.ends_on || e.ends_on >= today : e.starts_on >= `${today.slice(0, 7)}-01`);
  const monthly = current.filter((e) => e.recurrence === "monthly").reduce((s, e) => s + e.amount_cents, 0);
  const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" });

  return (
    <>
      <PageTitle>Configurações</PageTitle>
      <Panel title="Identidade visual">
        <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
          <ImageUpload shopId={shop.id} kind="logo" current={shop.logo_url} label="Emblema da barbearia"
            hint="Quadrada, PNG ou JPG, até 3 MB. Aparece no menu e na sua página." />
          <ImageUpload shopId={shop.id} kind="cover" current={shop.cover_url} label="Capa da página"
            hint="Horizontal (ex.: 1600 × 600), até 3 MB. Fica no topo da sua página de agendamento." />
        </div>
      </Panel>

      <div id="despesas" className="scroll-mt-24">
        <Panel title="Despesas">
          <p className="text-sm text-muted-foreground">
            Cadastre os gastos da barbearia. O Painel de dados desconta esses valores do faturamento e mostra o lucro líquido.
            Despesas fixas deste mês: <b className="text-foreground">{brl(monthly)}</b>
          </p>
          <ExpenseForm shopId={shop.id} today={today} />
          {current.length > 0 && (
            <ul className="divide-y rounded-lg border">
              {current.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{e.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {EXPENSE_CATEGORIES[e.category] ?? e.category} · {e.recurrence === "monthly" ? `Todo mês desde ${fmtDate(e.starts_on)}` : `Em ${fmtDate(e.starts_on)}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <b>{brl(e.amount_cents)}</b>
                    <form action={endExpense}>
                      <input type="hidden" name="shopId" value={shop.id} />
                      <input type="hidden" name="id" value={e.id} />
                      <button className="text-muted-foreground hover:text-brand-red" aria-label="Remover despesa" title="Remover"><Trash2 className="h-4 w-4" /></button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <SettingsForm shop={shop} />
    </>
  );
}
