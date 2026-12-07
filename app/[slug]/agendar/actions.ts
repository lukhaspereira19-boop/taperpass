"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isValidCpf, onlyDigits } from "@/lib/cpf";
import { chargeAppointment, PaymentError } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const Input = z.object({
  barbershopId: z.string().uuid(),
  barberId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startsAt: z.string().datetime(),
  paymentMode: z.enum(["online", "on_site", "subscription"]),
  cpf: z.string().optional(),
  notes: z.string().max(500).optional(),
});

const MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: "Faça login para agendar.",
  SLOT_TAKEN: "Esse horário acabou de ser reservado. Escolha outro.",
  SLOT_BLOCKED: "O barbeiro não está disponível nesse horário.",
  OUTSIDE_WORKING_HOURS: "Horário fora da agenda do barbeiro.",
  TOO_SOON: "Esse horário já não respeita a antecedência mínima.",
  TOO_FAR: "Data além da janela de agendamento.",
  SERVICE_NOT_OFFERED: "Esse barbeiro não faz esse serviço.",
  NO_ACTIVE_SUBSCRIPTION: "Você não tem assinatura ativa.",
  SERVICE_NOT_IN_PLAN: "Seu plano não cobre esse serviço.",
  PLAN_LIMIT_REACHED: "Você já usou todos os créditos do plano neste mês.",
  PAY_ON_SITE_DISABLED: "Essa barbearia não aceita pagamento no local.",
  ONLINE_PAYMENTS_DISABLED: "Essa barbearia ainda não aceita pagamento online.",
  TOO_MANY_PENDING: "Você já tem reservas aguardando pagamento.",
  SHOP_BILLING_INACTIVE: "Esta barbearia está com a agenda online pausada no momento.",
};

export type BookResult =
  | { ok: true; appointmentId: string; status: string; paymentId?: string }
  | { ok: false; error: string };

export async function bookAppointment(raw: z.infer<typeof Input>): Promise<BookResult> {
  const parsed = Input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Dados inválidos." };
  const i = parsed.data;
  const supabase = createClient();

  if (i.cpf) {
    if (!isValidCpf(i.cpf)) return { ok: false, error: "CPF inválido." };
    const { data: { user } } = await supabase.auth.getUser();
    if (user) await supabase.from("profiles").update({ cpf_cnpj: onlyDigits(i.cpf) }).eq("id", user.id);
  }

  const { data, error } = await supabase.rpc("book_appointment", {
    p_barbershop_id: i.barbershopId,
    p_barber_id: i.barberId,
    p_service_id: i.serviceId,
    p_starts_at: i.startsAt,
    p_payment_mode: i.paymentMode,
    p_notes: i.notes ?? null,
  }).single<{ id: string; status: string }>();

  if (error || !data) {
    const code = Object.keys(MESSAGES).find((k) => error?.message?.includes(k));
    return { ok: false, error: code ? MESSAGES[code] : "Não foi possível agendar. Tente novamente." };
  }

  let paymentId: string | undefined;
  if (data.status === "pending_payment") {
    try {
      paymentId = await chargeAppointment(data.id);
    } catch (e) {
      console.error("charge", e);
      // libera o horário se a cobrança não pôde ser criada
      await createAdminClient().from("appointments").update({ status: "cancelled" }).eq("id", data.id);
      return { ok: false, error: e instanceof PaymentError ? e.message : "Não foi possível gerar o pagamento. Tente novamente." };
    }
  }

  revalidatePath("/[slug]/minha-conta", "page");
  return { ok: true, appointmentId: data.id, status: data.status, paymentId };
}
