"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError } from "@/lib/panel";
import { applyMonthlyFeeToAsaas } from "@/lib/payments/service";
import { createPanelClient } from "@/lib/supabase/server";

export async function saveBarber(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const id = fd.get("id") ? String(fd.get("id")) : null;
  const display_name = String(fd.get("display_name") ?? "").trim();
  if (!display_name) return { error: "Informe o nome." };
  const values = {
    display_name,
    photo_url: String(fd.get("photo_url") ?? "").trim() || null,
    bio: String(fd.get("bio") ?? "").trim() || null,
  };
  const supabase = createPanelClient();
  const { error } = id
    ? await supabase.from("barbers").update({ ...values, is_active: fd.get("is_active") === "on" }).eq("id", id).eq("barbershop_id", shopId)
    : await supabase.from("barbers").insert({ ...values, barbershop_id: shopId });
  if (error) return { error: dbError(error) };
  // Mensalidade é por barbeiro ativo: ajusta o valor no Asaas (se falhar, o cron tenta de novo)
  await applyMonthlyFeeToAsaas(shopId).catch((e) => console.error("sync platform fee", shopId, e));
  revalidatePath(`/painel/${shopId}/barbeiros`);
  revalidatePath(`/painel/${shopId}/recebimentos`);
  return { ok: true, message: id ? "Barbeiro atualizado." : "Barbeiro adicionado. Agora defina os horários." };
}

export type HourInput = { weekday: number; start_time: string; end_time: string };

export async function saveHours(shopId: string, barberId: string, hours: HourInput[]): Promise<ActionState> {
  if (hours.some((h) => h.end_time <= h.start_time)) return { error: "O fim precisa ser depois do início." };
  const { error } = await createPanelClient().rpc("set_working_hours", { p_barber_id: barberId, p_hours: hours });
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}/barbeiros`);
  return { ok: true, message: "Horários salvos." };
}

export async function inviteMember(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const { error } = await createPanelClient().rpc("add_member_by_email", {
    p_barbershop_id: shopId,
    p_email: String(fd.get("email") ?? ""),
    p_role: String(fd.get("role") ?? "barber"),
    p_barber_id: fd.get("barber_id") ? String(fd.get("barber_id")) : null,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}/barbeiros`);
  return { ok: true, message: "Acesso liberado. A pessoa já pode abrir o painel." };
}
