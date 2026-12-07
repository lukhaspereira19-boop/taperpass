"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { AsaasError } from "@/lib/asaas/client";
import { createSubaccount, type SubaccountInput } from "@/lib/asaas/api";
import { isValidCnpj, isValidCpf, onlyDigits } from "@/lib/cpf";
import { requireMember } from "@/lib/panel";
import { activatePlatformBilling, PaymentError } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** Cria a subconta Asaas da barbearia (recebe o split) e ativa pagamentos online. Só o dono. */
export async function activatePayments(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = s(fd, "shopId");
  const { role, shop } = await requireMember(shopId);
  if (role !== "owner") return { error: "Só o dono pode ativar recebimentos." };
  if (shop.online_payments_enabled) return { ok: true, message: "Recebimentos já estão ativos." };

  const doc = onlyDigits(s(fd, "cpfCnpj"));
  const isPf = doc.length === 11;
  if (isPf ? !isValidCpf(doc) : !isValidCnpj(doc)) return { error: "CPF/CNPJ inválido." };
  const income = Number(s(fd, "incomeValue").replace(/\./g, "").replace(",", "."));
  if (!income || income <= 0) return { error: "Informe o faturamento mensal." };

  const input: SubaccountInput = {
    name: s(fd, "name"), email: s(fd, "email"), cpfCnpj: doc, mobilePhone: onlyDigits(s(fd, "mobilePhone")),
    incomeValue: income, postalCode: onlyDigits(s(fd, "postalCode")), address: s(fd, "address"),
    addressNumber: s(fd, "addressNumber"), complement: s(fd, "complement") || undefined, province: s(fd, "province"),
    ...(isPf ? { birthDate: s(fd, "birthDate") } : { companyType: s(fd, "companyType") as SubaccountInput["companyType"] }),
  };
  if (isPf && !input.birthDate) return { error: "Informe a data de nascimento." };

  try {
    const acc = await createSubaccount(input);
    const { error } = await createAdminClient().rpc("store_asaas_subaccount", {
      p_barbershop_id: shopId, p_account_id: acc.id, p_wallet_id: acc.walletId, p_api_key: acc.apiKey, p_cpf_cnpj: doc,
    });
    if (error) throw error;
  } catch (e) {
    console.error("subaccount", e);
    return { error: e instanceof AsaasError ? `Asaas: ${e.message}` : "Não foi possível criar a conta de recebimento." };
  }
  revalidatePath(`/painel/${shopId}`, "layout");
  return { ok: true, message: "Recebimentos ativados! Confira seu e-mail do Asaas para concluir o envio de documentos." };
}

/** Ativa a mensalidade TaperPass (uso avulso) da barbearia. Só o dono. */
export async function activatePlatformPlan(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = s(fd, "shopId");
  const { role } = await requireMember(shopId);
  if (role !== "owner") return { error: "Só o dono pode ativar a mensalidade." };
  const doc = onlyDigits(s(fd, "cpfCnpj"));
  if (!(doc.length === 11 ? isValidCpf(doc) : isValidCnpj(doc))) return { error: "CPF/CNPJ inválido." };
  let result: { paymentId: string | null; firstDueDate: string };
  try {
    result = await activatePlatformBilling(shopId, { name: s(fd, "name"), email: s(fd, "email"), cpfCnpj: doc });
  } catch (e) {
    console.error("platform billing", e);
    return { error: e instanceof PaymentError ? e.message : e instanceof AsaasError ? `Asaas: ${e.message}` : "Não foi possível ativar a mensalidade." };
  }
  revalidatePath(`/painel/${shopId}`, "layout");
  if (result.paymentId) redirect(`/painel/${shopId}/recebimentos/pagamento/${result.paymentId}`);
  const [y, m, d] = result.firstDueDate.split("-");
  return { ok: true, message: `Mensalidade ativada. 1ª cobrança em ${d}/${m}/${y}; o Asaas envia a fatura por e-mail.` };
}
