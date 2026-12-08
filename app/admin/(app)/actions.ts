"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { applyMonthlyFeeToAsaas, applyShopFeeToAsaas, cancelPlatformBillingForExemptShops } from "@/lib/payments/service";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

const MODES = ["auto", "avulso", "clube", "cortesia"] as const;
const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(",", ".");
  return s === "" ? null : Number(s);
};
const done = (id: string, message: string): ActionState => {
  revalidatePath("/admin");
  revalidatePath("/admin/barbearias");
  revalidatePath(`/admin/barbearias/${id}`);
  return { ok: true, message };
};
const asaasWarn = (e: unknown) =>
  ` Atenção: não foi possível atualizar no Asaas agora (${e instanceof Error ? e.message : "erro"}). As próximas cobranças já usam o valor novo.`;

export async function toggleShopActive(fd: FormData) {
  const id = String(fd.get("id") ?? "");
  const active = fd.get("active") === "true";
  const { error } = await createClient().rpc("admin_set_shop_active", { p_barbershop_id: id, p_active: active });
  if (error) throw new Error("Não foi possível alterar a barbearia.");
  revalidatePath("/admin");
  revalidatePath("/admin/barbearias");
  revalidatePath(`/admin/barbearias/${id}`);
}

export async function setShopPlan(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("shopId") ?? "");
  const mode = String(fd.get("plan_mode") ?? "") as (typeof MODES)[number];
  if (!MODES.includes(mode)) return { error: "Plano inválido." };
  const { error } = await createClient().rpc("admin_set_shop_plan", { p_barbershop_id: id, p_mode: mode });
  if (error) return { error: error.message.includes("forbidden") ? "Sem permissão." : "Não foi possível mudar o plano." };
  let extra = "";
  try {
    if (mode === "cortesia") await cancelPlatformBillingForExemptShops();
    else if (await applyMonthlyFeeToAsaas(id)) extra = " Valor da mensalidade atualizado no Asaas.";
  } catch (e) { extra = asaasWarn(e); }
  return done(id, "Plano atualizado." + extra);
}

export async function setShopFee(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("shopId") ?? "");
  const fee = num(fd.get("fee_percent")); // vazio = volta para a tabela por faixa
  if (fee !== null && (!Number.isFinite(fee) || fee < 0 || fee > 100)) return { error: "Taxa deve ficar entre 0 e 100%." };
  const { error } = await createClient().rpc("admin_set_shop_fee", { p_barbershop_id: id, p_fee_percent: fee });
  if (error) return { error: "Não foi possível salvar a taxa." };
  let extra = "";
  try {
    const n = await applyShopFeeToAsaas(id);
    if (n) extra = ` Split atualizado em ${n} assinatura(s) do clube.`;
  } catch (e) { extra = asaasWarn(e); }
  return done(id, (fee === null ? "Taxa voltou para a tabela por faixa." : "Taxa manual salva.") + extra);
}

export async function setMonthlyDiscount(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("shopId") ?? "");
  const pct = num(fd.get("discount_percent")) ?? 0;
  if (!Number.isFinite(pct) || pct < 0 || pct > 90) return { error: "Desconto entre 0 e 90%. Para isentar, use o plano Cortesia." };
  const { error } = await createClient().rpc("admin_set_monthly_discount", { p_barbershop_id: id, p_discount_percent: pct });
  if (error) return { error: "Não foi possível salvar o desconto." };
  let extra = "";
  try { if (await applyMonthlyFeeToAsaas(id)) extra = " Valor atualizado na assinatura do Asaas."; } catch (e) { extra = asaasWarn(e); }
  return done(id, "Desconto salvo." + extra);
}

export async function setTrialEnd(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("shopId") ?? "");
  const d = String(fd.get("trial_ends_at") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: "Data inválida." };
  const { error } = await createClient().rpc("admin_set_trial_end", { p_barbershop_id: id, p_trial_ends_at: `${d}T23:59:59-03:00` });
  if (error) return { error: "Não foi possível salvar a data." };
  return done(id, "Teste grátis atualizado.");
}

export async function setShopNotes(_: ActionState, fd: FormData): Promise<ActionState> {
  const id = String(fd.get("shopId") ?? "");
  const { error } = await createClient().rpc("admin_set_shop_notes", { p_barbershop_id: id, p_notes: String(fd.get("notes") ?? "").slice(0, 2000) });
  if (error) return { error: "Não foi possível salvar." };
  return done(id, "Observações salvas.");
}
