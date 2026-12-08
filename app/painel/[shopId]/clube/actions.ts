"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError, parseBRL } from "@/lib/panel";
import { createPanelClient } from "@/lib/supabase/server";

export async function savePlan(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const id = fd.get("id") ? String(fd.get("id")) : null;
  const name = String(fd.get("name") ?? "").trim();
  const price = parseBRL(fd.get("price"));
  const usesRaw = String(fd.get("uses_per_cycle") ?? "").trim();
  const uses = usesRaw ? Number(usesRaw) : null;
  const serviceIds = fd.getAll("service_ids").map(String);
  if (!name) return { error: "Informe o nome do plano." };
  if (!price) return { error: "Preço inválido." };
  if (uses !== null && (!Number.isInteger(uses) || uses < 1)) return { error: "Usos por mês: número inteiro ou vazio (ilimitado)." };
  if (!serviceIds.length) return { error: "Escolha ao menos um serviço coberto." };

  const supabase = createPanelClient();
  const values = { name, price_cents: price, uses_per_cycle: uses, description: String(fd.get("description") ?? "").trim() || null };
  const { data, error } = id
    ? await supabase.from("subscription_plans").update({ ...values, is_active: fd.get("is_active") === "on" }).eq("id", id).select("id").single()
    : await supabase.from("subscription_plans").insert({ ...values, barbershop_id: shopId }).select("id").single();
  if (error || !data) return { error: dbError(error) };

  await supabase.from("plan_services").delete().eq("plan_id", data.id);
  const { error: e2 } = await supabase.from("plan_services").insert(serviceIds.map((service_id) => ({ plan_id: data.id, service_id })));
  if (e2) return { error: dbError(e2) };

  // O valor vai para o Asaas quando o cliente assina (cada assinatura guarda o preço da adesão).
  revalidatePath(`/painel/${shopId}/clube`);
  return { ok: true, message: id ? "Plano atualizado." : "Plano criado." };
}
