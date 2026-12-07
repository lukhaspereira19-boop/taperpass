"use server";
import { isValidCpf, onlyDigits } from "@/lib/cpf";
import { PaymentError, subscribeToPlan } from "@/lib/payments/service";
import { createClient } from "@/lib/supabase/server";

export async function subscribe(planId: string, cpf?: string): Promise<{ paymentId?: string; error?: string }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Faça login novamente." };
  if (cpf) {
    if (!isValidCpf(cpf)) return { error: "CPF inválido." };
    await supabase.from("profiles").update({ cpf_cnpj: onlyDigits(cpf) }).eq("id", user.id);
  }
  try {
    return { paymentId: await subscribeToPlan(user.id, planId) };
  } catch (e) {
    console.error("subscribe", e);
    return { error: e instanceof PaymentError ? e.message : "Não foi possível criar a assinatura. Tente novamente." };
  }
}
