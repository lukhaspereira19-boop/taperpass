"use server";
import { revalidatePath } from "next/cache";
import { dbError } from "@/lib/panel";
import { voidOrRefundAppointment } from "@/lib/payments/service";
import { createPanelClient } from "@/lib/supabase/server";

export type StaffAction = "confirm_deposit" | "complete" | "no_show" | "cancel";

export async function updateAppointment(shopId: string, appointmentId: string, action: StaffAction) {
  const { error } = await createPanelClient().rpc("staff_update_appointment", {
    p_appointment_id: appointmentId, p_action: action,
  });
  if (error) return { error: dbError(error) };
  if (action === "cancel") {
    // apaga cobrança em aberto ou estorna o que foi pago online
    await voidOrRefundAppointment(appointmentId).catch((e) => console.error("refund", e));
  }
  revalidatePath(`/painel/${shopId}`, "layout");
  return { ok: true };
}
