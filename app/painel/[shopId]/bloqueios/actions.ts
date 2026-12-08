"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError } from "@/lib/panel";
import { createPanelClient } from "@/lib/supabase/server";
import { addDays, zonedToUtc } from "@/lib/tz";

export async function createBlock(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const tz = String(fd.get("tz"));
  const barberId = String(fd.get("barber_id") ?? "");
  const startDate = String(fd.get("start_date") ?? "");
  const endDate = String(fd.get("end_date") || startDate);
  const allDay = fd.get("all_day") === "on";
  const startTime = allDay ? "00:00" : String(fd.get("start_time") || "00:00");
  const endTime = allDay ? null : String(fd.get("end_time") || "");
  if (!barberId || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return { error: "Escolha barbeiro e data." };

  const startsAt = zonedToUtc(startDate, startTime, tz);
  const endsAt = endTime ? zonedToUtc(endDate, endTime, tz) : zonedToUtc(addDays(endDate, 1), "00:00", tz);
  if (endsAt <= startsAt) return { error: "O fim precisa ser depois do início." };

  const supabase = createPanelClient();
  // Avisa (não impede) se já houver clientes marcados no período
  const { count } = await supabase.from("appointments").select("id", { count: "exact", head: true })
    .eq("barber_id", barberId).in("status", ["pending_payment", "confirmed"])
    .lt("starts_at", endsAt.toISOString()).gt("ends_at", startsAt.toISOString());

  const { error } = await supabase.from("schedule_blocks").insert({
    barber_id: barberId, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(),
    reason: String(fd.get("reason") ?? "").trim() || null,
  });
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}/bloqueios`);
  return {
    ok: true,
    message: count ? `Bloqueio criado. Atenção: ${count} agendamento(s) já marcados nesse período. Veja na agenda.` : "Bloqueio criado.",
  };
}

export async function deleteBlock(shopId: string, id: string) {
  const { error } = await createPanelClient().from("schedule_blocks").delete().eq("id", id);
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}/bloqueios`);
  return { ok: true };
}
