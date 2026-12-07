"use server";
import { revalidatePath } from "next/cache";
import { cancelSubscription, PaymentError, voidOrRefundAppointment } from "@/lib/payments/service";
import { createClient } from "@/lib/supabase/server";

export async function cancelAppointment(appointmentId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await createClient().rpc("cancel_my_appointment", { p_appointment_id: appointmentId });
  if (error) {
    return {
      ok: false,
      error: error.message.includes("CANCELLATION_WINDOW_CLOSED")
        ? "Prazo de cancelamento encerrado. Fale com a barbearia."
        : "Não foi possível cancelar.",
    };
  }
  await voidOrRefundAppointment(appointmentId).catch((e) => console.error("refund", e));
  revalidatePath("/[slug]/minha-conta", "page");
  return { ok: true };
}

export async function cancelMySubscription(customerSubscriptionId: string): Promise<{ ok: boolean; error?: string }> {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return { ok: false, error: "Faça login novamente." };
  try {
    await cancelSubscription(user.id, customerSubscriptionId);
  } catch (e) {
    return { ok: false, error: e instanceof PaymentError ? e.message : "Não foi possível cancelar." };
  }
  revalidatePath("/[slug]/minha-conta", "page");
  return { ok: true };
}
