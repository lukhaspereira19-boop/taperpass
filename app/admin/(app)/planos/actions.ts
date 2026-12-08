"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { currentSuperAdmin } from "@/lib/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(/\./g, "").replace(",", ".");
  return s === "" ? null : Number(s);
};
const int = (v: FormDataEntryValue | null) => { const n = num(v); return n == null ? null : Math.round(n); };

export async function savePlatformSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await currentSuperAdmin())) return { error: "Sem permissão." };
  const fee = num(fd.get("monthly_fee"));
  const values = {
    platform_monthly_fee_cents: fee == null ? null : Math.round(fee * 100),
    subscription_unlock_threshold: int(fd.get("threshold")),
    active_window_days: int(fd.get("window")),
    warn_days: int(fd.get("warn")),
    grace_days: int(fd.get("grace")),
    fee_on_single_payments: fd.get("fee_on_single") === "on",
  };
  if (Object.values(values).some((v) => v === null || (typeof v === "number" && (!Number.isFinite(v) || v < 0)))) {
    return { error: "Preencha todos os campos com números válidos." };
  }
  if (values.grace_days! < values.warn_days!) return { error: "A tolerância para bloquear precisa ser maior ou igual ao aviso." };
  const { error } = await createAdminClient().from("platform_settings").update({ ...values, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) return { error: "Não foi possível salvar." };
  revalidatePath("/admin/planos");
  return { ok: true, message: "Regras salvas. Valem para novas cobranças." };
}

export async function saveTiers(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await currentSuperAdmin())) return { error: "Sem permissão." };
  const names = fd.getAll("name").map(String), mins = fd.getAll("min"), maxs = fd.getAll("max"), fees = fd.getAll("fee");
  const rows = names.map((name, i) => ({ name: name.trim(), min_active: int(mins[i]), max_active: int(maxs[i]), fee_percent: num(fees[i]) }))
    .filter((r) => r.name || r.min_active != null || r.fee_percent != null);
  if (!rows.length) return { error: "Informe pelo menos uma faixa." };
  for (const r of rows) {
    if (!r.name || r.min_active == null || r.fee_percent == null || r.fee_percent < 0 || r.fee_percent > 100 ||
        (r.max_active != null && r.max_active < r.min_active)) {
      return { error: "Cada faixa precisa de nome, mínimo, taxa entre 0 e 100% e máximo maior que o mínimo (ou vazio)." };
    }
  }
  rows.sort((a, b) => a.min_active! - b.min_active!);
  const db = createAdminClient();
  const del = await db.from("saas_pricing_tiers").delete().gte("min_active", 0);
  if (del.error) return { error: "Não foi possível salvar as faixas." };
  const { error } = await db.from("saas_pricing_tiers").insert(rows);
  if (error) return { error: "Não foi possível salvar as faixas." };
  revalidatePath("/admin/planos");
  return { ok: true, message: "Faixas salvas. Barbearias com taxa manual não mudam." };
}
