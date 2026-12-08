import "server-only";
import {
  createCustomer, createPayment, createSubscription, deletePayment, deleteSubscription, getPayment, getPixQrCode,
  listSubscriptionPayments, refundPayment, shopSplit, updatePaymentSplit, updateSubscriptionSplit, updateSubscriptionValue, type AsaasPayment,
} from "@/lib/asaas/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { toZonedDate } from "@/lib/tz";

/** Erro com mensagem já pronta para o usuário. */
export class PaymentError extends Error {}

const cents = (v: number | undefined | null) => (v == null ? null : Math.round(v * 100));
const reais = (c: number) => Math.round(c) / 100;

async function shopPaymentsSetup(shopId: string) {
  const db = createAdminClient();
  const { data } = await db.from("barbershops")
    .select("id, name, slug, timezone, online_payments_enabled, subscriptions_unlocked_at, barbershop_billing_accounts(asaas_wallet_id)")
    .eq("id", shopId).single();
  const wallet = (data?.barbershop_billing_accounts as unknown as { asaas_wallet_id: string | null } | null)?.asaas_wallet_id;
  if (!data?.online_payments_enabled || !wallet) throw new PaymentError("Esta barbearia ainda não ativou pagamentos online.");
  return { ...data, wallet };
}

async function feeFor(shopId: string, kind: "appointment" | "deposit" | "subscription") {
  const { data, error } = await createAdminClient().rpc("platform_fee_for", { p_barbershop_id: shopId, p_kind: kind });
  if (error) throw error;
  return Number(data);
}

/** Customer no Asaas (conta master), 1 por usuário. Exige CPF no perfil. */
export async function ensureAsaasCustomer(userId: string): Promise<string> {
  const db = createAdminClient();
  const { data: link } = await db.from("customer_asaas_links").select("asaas_customer_id").eq("user_id", userId).maybeSingle();
  if (link) return link.asaas_customer_id;

  const { data: p } = await db.from("profiles").select("full_name, email, cpf_cnpj, phone").eq("id", userId).single();
  if (!p?.cpf_cnpj) throw new PaymentError("Informe seu CPF para pagar online.");
  const c = await createCustomer({
    name: p.full_name ?? p.email ?? "Cliente", cpfCnpj: p.cpf_cnpj, email: p.email, mobilePhone: p.phone, externalReference: userId,
  });
  await db.from("customer_asaas_links").upsert({ user_id: userId, asaas_customer_id: c.id }, { onConflict: "user_id", ignoreDuplicates: true });
  return c.id;
}

async function attachPix(paymentRowId: string, asaasPaymentId: string) {
  try {
    const qr = await getPixQrCode(asaasPaymentId);
    await createAdminClient().from("payments").update({ pix_qr_code: qr.encodedImage, pix_copy_paste: qr.payload }).eq("id", paymentRowId);
  } catch (e) {
    console.error("pixQrCode", e); // fatura (invoiceUrl) continua disponível
  }
}

/** Cobrança de agendamento em pending_payment: integral (Pix ou cartão) ou sinal (Pix). Retorna id em `payments`. */
export async function chargeAppointment(appointmentId: string): Promise<string> {
  const db = createAdminClient();
  const { data: a } = await db.from("appointments")
    .select("id, barbershop_id, customer_id, status, payment_mode, price_cents, deposit_cents, services(name)")
    .eq("id", appointmentId).single();
  if (!a || a.status !== "pending_payment") throw new PaymentError("Agendamento não está aguardando pagamento.");

  const { data: existing } = await db.from("payments").select("id")
    .eq("appointment_id", a.id).in("status", ["pending", "overdue"]).maybeSingle();
  if (existing) return existing.id;

  const shop = await shopPaymentsSetup(a.barbershop_id);
  const kind = a.payment_mode === "on_site" && a.deposit_cents > 0 ? "deposit" : "appointment";
  const amount = kind === "deposit" ? a.deposit_cents : a.price_cents;
  if (amount < 500) throw new PaymentError("Valor mínimo para pagamento online é R$ 5,00.");
  const fee = await feeFor(shop.id, kind);
  const customer = await ensureAsaasCustomer(a.customer_id);
  const service = (a.services as unknown as { name: string } | null)?.name ?? "Serviço";

  const pay = await createPayment({
    customer,
    billingType: kind === "deposit" ? "PIX" : "UNDEFINED",   // UNDEFINED: Pix ou cartão na fatura
    value: reais(amount),
    dueDate: toZonedDate(new Date(), shop.timezone),
    description: `${kind === "deposit" ? "Sinal · " : ""}${service} · ${shop.name}`,
    externalReference: a.id,
    split: shopSplit(shop.wallet, fee),
  });

  const { data: row, error } = await db.from("payments").insert({
    barbershop_id: shop.id, customer_id: a.customer_id, appointment_id: a.id, kind,
    method: kind === "deposit" ? "pix" : null, billing_type: pay.billingType,
    amount_cents: amount, fee_percent: fee, asaas_payment_id: pay.id, invoice_url: pay.invoiceUrl, due_date: pay.dueDate,
  }).select("id").single();
  if (error || !row) {
    await deletePayment(pay.id).catch(() => {});
    throw error ?? new Error("payments insert");
  }
  await attachPix(row.id, pay.id);
  return row.id;
}

/** Assinatura do clube: Asaas UNDEFINED mensal (Pix, Pix Automático quando elegível, ou cartão na fatura). */
export async function subscribeToPlan(userId: string, planId: string): Promise<string> {
  const db = createAdminClient();
  const { data: plan } = await db.from("subscription_plans")
    .select("id, name, price_cents, is_active, barbershop_id").eq("id", planId).single();
  if (!plan?.is_active) throw new PaymentError("Plano indisponível.");
  const shop = await shopPaymentsSetup(plan.barbershop_id);
  const { data: selling } = await db.rpc("club_selling", { p_barbershop_id: shop.id });
  if (!selling) throw new PaymentError("Clube indisponível nesta barbearia no momento.");

  const { data: live } = await db.from("customer_subscriptions")
    .select("id, status, asaas_subscription_id")
    .eq("barbershop_id", shop.id).eq("customer_id", userId).in("status", ["pending", "active", "past_due"]).maybeSingle();
  if (live && live.status !== "pending") throw new PaymentError("Você já tem uma assinatura nesta barbearia.");
  if (live?.asaas_subscription_id) {        // retomada: devolve a cobrança em aberto
    const { data: p } = await db.from("payments").select("id").eq("customer_subscription_id", live.id)
      .in("status", ["pending", "overdue"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (p) return p.id;
  }
  if (live) {                               // pendente sem cobrança: descarta e recria
    if (live.asaas_subscription_id) await deleteSubscription(live.asaas_subscription_id).catch(() => {});
    await db.from("customer_subscriptions").delete().eq("id", live.id);
  }

  const customer = await ensureAsaasCustomer(userId);
  const { data: cs, error } = await db.from("customer_subscriptions")
    .insert({ barbershop_id: shop.id, plan_id: plan.id, customer_id: userId, status: "pending" }).select("id").single();
  if (error || !cs) throw error ?? new Error("customer_subscriptions insert");

  const fee = await feeFor(shop.id, "subscription");
  let subId: string | null = null;
  try {
    const sub = await createSubscription({
      customer, billingType: "UNDEFINED", cycle: "MONTHLY",
      value: reais(plan.price_cents), nextDueDate: toZonedDate(new Date(), shop.timezone),
      description: `${plan.name} · ${shop.name}`, externalReference: cs.id, split: shopSplit(shop.wallet, fee),
    });
    subId = sub.id;
    await db.from("customer_subscriptions").update({ asaas_subscription_id: sub.id }).eq("id", cs.id);

    const first = (await listSubscriptionPayments(sub.id)).data[0];
    if (!first) throw new PaymentError("Cobrança ainda não gerada. Tente de novo em instantes.");
    const rowId = await upsertSubscriptionPayment(first, fee);
    await attachPix(rowId, first.id);
    return rowId;
  } catch (e) {
    if (subId) await deleteSubscription(subId).catch(() => {});
    await db.from("customer_subscriptions").delete().eq("id", cs.id);
    throw e;
  }
}

/** Cobrança gerada por assinatura: clube do cliente OU mensalidade TaperPass da barbearia. */
async function upsertSubscriptionPayment(p: AsaasPayment, fee: number | null): Promise<string> {
  const db = createAdminClient();
  const base = {
    p_asaas_subscription_id: p.subscription, p_asaas_payment_id: p.id, p_amount_cents: cents(p.value),
    p_due_date: p.dueDate, p_invoice_url: p.invoiceUrl, p_billing_type: p.billingType,
  };
  const { data, error } = await db.rpc("asaas_upsert_subscription_payment", { ...base, p_fee_percent: fee });
  if (error) throw error;
  if (data) return data as string;
  const { data: fee2, error: e2 } = await db.rpc("asaas_upsert_platform_fee_payment", base);
  if (e2 || !fee2) throw e2 ?? new Error(`assinatura ${p.subscription} não encontrada`);
  return fee2 as string;
}

/**
 * Mensalidade TaperPass por barbeiro ativo (sem split: fica toda na conta master).
 * Só gestão: 1 = R$ 89,90 · 2 = R$ 139,90 · 3 = R$ 199,90 · +R$ 42,90 por barbeiro acima de 3.
 * Clube liberado: R$ 29,90 por barbeiro (mínimo R$ 89,90) + % do clube. Só a Cortesia não paga.
 * O valor é calculado no banco (private.platform_fee_cents) e atualizado no Asaas por syncPlatformFees.
 * 1ª cobrança no fim do teste grátis (ou hoje, se já acabou). Retorna o pagamento se vencer hoje.
 */
export async function activatePlatformBilling(shopId: string, payer: { name: string; email: string; cpfCnpj: string }) {
  const db = createAdminClient();
  const [{ data: shop }, { data: acc }, { data: info }] = await Promise.all([
    db.from("barbershops").select("id, name, timezone, trial_ends_at, subscriptions_unlocked_at").eq("id", shopId).single(),
    db.from("barbershop_billing_accounts").select("asaas_customer_id, platform_subscription_id, platform_billing_status").eq("barbershop_id", shopId).single(),
    db.rpc("shop_fee_info", { p_barbershop_id: shopId }),
  ]);
  const settings = info as { platform_monthly_fee_cents: number; platform_billing_state: string } | null; // já com desconto
  if (!shop || !acc || !settings) throw new PaymentError("Barbearia não encontrada.");
  if (settings.platform_billing_state === "exempt") throw new PaymentError("Sua barbearia está isenta da mensalidade.");
  if (acc.platform_subscription_id && acc.platform_billing_status !== "cancelled") {
    throw new PaymentError("A mensalidade já está ativa.");
  }

  const customer = acc.asaas_customer_id ?? (await createCustomer({
    name: payer.name, cpfCnpj: payer.cpfCnpj, email: payer.email, externalReference: `shop:${shop.id}`,
  })).id;

  const today = toZonedDate(new Date(), shop.timezone);
  const trialEnd = toZonedDate(new Date(shop.trial_ends_at), shop.timezone);
  const nextDueDate = trialEnd > today ? trialEnd : today;

  const sub = await createSubscription({
    customer, billingType: "UNDEFINED", cycle: "MONTHLY", value: reais(settings.platform_monthly_fee_cents),
    nextDueDate, description: `Mensalidade TaperPass · ${shop.name}`, externalReference: `shop:${shop.id}`, split: [],
  });
  const { error } = await db.rpc("store_platform_subscription", {
    p_barbershop_id: shop.id, p_asaas_customer_id: customer, p_asaas_subscription_id: sub.id,
  });
  if (error) { await deleteSubscription(sub.id).catch(() => {}); throw error; }

  if (nextDueDate !== today) return { paymentId: null, firstDueDate: nextDueDate };
  const first = (await listSubscriptionPayments(sub.id)).data[0];
  if (!first) return { paymentId: null, firstDueDate: nextDueDate };
  const rowId = await upsertSubscriptionPayment(first, null);
  await attachPix(rowId, first.id);
  return { paymentId: rowId, firstDueDate: nextDueDate };
}

/** Cancelamento de agendamento: apaga cobrança em aberto ou estorna a paga. */
export async function voidOrRefundAppointment(appointmentId: string) {
  const db = createAdminClient();
  const { data: pays } = await db.from("payments").select("asaas_payment_id, status")
    .eq("appointment_id", appointmentId).not("asaas_payment_id", "is", null);
  for (const p of pays ?? []) {
    if (p.status === "pending" || p.status === "overdue") {
      await deletePayment(p.asaas_payment_id!);
      await db.rpc("asaas_payment_event", { p_asaas_payment_id: p.asaas_payment_id, p_event: "PAYMENT_DELETED" });
    } else if (p.status === "received" || p.status === "confirmed") {
      await refundPayment(p.asaas_payment_id!); // webhook PAYMENT_REFUNDED atualiza o banco
    }
  }
}

/** Cliente cancela o clube: para de cobrar; benefício vale até o fim do período pago. */
export async function cancelSubscription(userId: string, customerSubscriptionId: string) {
  const db = createAdminClient();
  const { data: cs } = await db.from("customer_subscriptions").select("asaas_subscription_id, customer_id")
    .eq("id", customerSubscriptionId).single();
  if (!cs || cs.customer_id !== userId) throw new PaymentError("Assinatura não encontrada.");
  if (cs.asaas_subscription_id) {
    await deleteSubscription(cs.asaas_subscription_id);
    await db.rpc("asaas_subscription_ended", { p_asaas_subscription_id: cs.asaas_subscription_id });
  }
}

// ---------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------
export type AsaasEvent = {
  id: string; event: string;
  payment?: { id: string; subscription?: string | null };
  subscription?: { id: string };
};

export async function handleAsaasEvent(evt: AsaasEvent) {
  const db = createAdminClient();
  switch (evt.event) {
    case "PAYMENT_CREATED": {
      if (!evt.payment?.subscription) return;          // avulsos já foram gravados na criação
      const p = await getPayment(evt.payment.id);      // fonte da verdade = API, não o payload
      const { data: cs } = await db.from("customer_subscriptions").select("barbershop_id")
        .eq("asaas_subscription_id", p.subscription!).maybeSingle();
      if (!cs) {                                       // mensalidade TaperPass: sem split
        await upsertSubscriptionPayment(p, null);
        await cancelPlatformBillingForExemptShops();  // virou Cortesia? não cobra mais
        await syncPlatformFees();                     // barbeiros/clube mudaram? ajusta o valor (também desta cobrança)
        return;
      }
      // Taxa recalculada pela faixa atual: ajusta esta cobrança e o modelo das próximas
      const shop = await shopPaymentsSetup(cs.barbershop_id);
      const fee = await feeFor(cs.barbershop_id, "subscription");
      const split = shopSplit(shop.wallet, fee);
      await updatePaymentSplit(p.id, split);
      await updateSubscriptionSplit(p.subscription!, split);
      await upsertSubscriptionPayment(p, fee);
      return;
    }
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_RECEIVED": {
      const p = await getPayment(evt.payment!.id);
      if (p.subscription) await upsertSubscriptionPayment(p, null);
      const paidAt = p.clientPaymentDate ?? p.paymentDate ?? p.confirmedDate ?? null;
      const { data: result, error } = await db.rpc("asaas_payment_paid", {
        p_asaas_payment_id: p.id, p_paid_at: paidAt, p_net_cents: cents(p.netValue), p_billing_type: p.billingType,
      });
      if (error) throw error;
      if (result === "refund_needed") await refundPayment(p.id); // horário já foi tomado
      return;
    }
    case "PAYMENT_OVERDUE":
    case "PAYMENT_REFUNDED":
    case "PAYMENT_DELETED": {
      const { error } = await db.rpc("asaas_payment_event", { p_asaas_payment_id: evt.payment!.id, p_event: evt.event });
      if (error) throw error;
      return;
    }
    case "SUBSCRIPTION_DELETED":
    case "SUBSCRIPTION_INACTIVATED": {
      const { error } = await db.rpc("asaas_subscription_ended", { p_asaas_subscription_id: evt.subscription!.id });
      if (error) throw error;
      return;
    }
    default:
      return; // demais eventos: só registrados
  }
}

/** Plano Cortesia = sem mensalidade: cancela a assinatura e apaga cobranças em aberto. */
export async function cancelPlatformBillingForExemptShops() {
  const db = createAdminClient();
  const { data } = await db.rpc("platform_subscriptions_to_cancel");
  let n = 0;
  for (const row of (data ?? []) as { barbershop_id: string; platform_subscription_id: string }[]) {
    try {
      const { data: open } = await db.from("payments").select("asaas_payment_id")
        .eq("barbershop_id", row.barbershop_id).eq("kind", "saas_fee").in("status", ["pending", "overdue"]);
      for (const p of open ?? []) {
        await deletePayment(p.asaas_payment_id!).catch(() => {});
        await db.rpc("asaas_payment_event", { p_asaas_payment_id: p.asaas_payment_id, p_event: "PAYMENT_DELETED" });
      }
      await deleteSubscription(row.platform_subscription_id);
      await db.rpc("asaas_subscription_ended", { p_asaas_subscription_id: row.platform_subscription_id });
      n++;
    } catch (e) { console.error("cancel platform billing", row.barbershop_id, e); }
  }
  return n;
}

/** Apaga no Asaas cobranças de reservas que expiraram (rodar a cada poucos minutos). */
export async function voidExpiredHoldCharges() {
  const db = createAdminClient();
  const { data } = await db.from("payments")
    .select("asaas_payment_id, appointments!inner(status, cancel_reason)")
    .eq("status", "pending").eq("appointments.status", "cancelled").eq("appointments.cancel_reason", "hold_expired").limit(50);
  let n = 0;
  for (const p of data ?? []) {
    try {
      await deletePayment(p.asaas_payment_id!);
      await db.rpc("asaas_payment_event", { p_asaas_payment_id: p.asaas_payment_id, p_event: "PAYMENT_DELETED" });
      n++;
    } catch (e) { console.error("void", p.asaas_payment_id, e); }
  }
  return n;
}

/**
 * Super Admin mudou a taxa: reaplica o split nas assinaturas do clube (próximas cobranças)
 * e nas cobranças em aberto. Retorna quantas assinaturas foram ajustadas.
 */
export async function applyShopFeeToAsaas(shopId: string) {
  const db = createAdminClient();
  const { data: shop } = await db.from("barbershops")
    .select("online_payments_enabled, barbershop_billing_accounts(asaas_wallet_id)").eq("id", shopId).single();
  const wallet = (shop?.barbershop_billing_accounts as unknown as { asaas_wallet_id: string | null } | null)?.asaas_wallet_id;
  if (!shop?.online_payments_enabled || !wallet) return 0;
  const fee = await feeFor(shopId, "subscription");
  const split = shopSplit(wallet, fee);
  const { data } = await db.rpc("club_charges_to_resplit", { p_barbershop_id: shopId });
  let n = 0;
  for (const row of (data ?? []) as { asaas_subscription_id: string; pending_payment_ids: string[] }[]) {
    await updateSubscriptionSplit(row.asaas_subscription_id, split);
    for (const id of row.pending_payment_ids ?? []) {
      await updatePaymentSplit(id, split);
      await db.from("payments").update({ fee_percent: fee }).eq("asaas_payment_id", id);
    }
    n++;
  }
  return n;
}

/**
 * Valor da mensalidade mudou (barbeiros ativos, clube liberado, plano ou desconto):
 * atualiza a assinatura no Asaas, inclusive cobranças em aberto. Não faz nada se o valor já está certo.
 */
export async function applyMonthlyFeeToAsaas(shopId: string) {
  const db = createAdminClient();
  const [{ data: acc }, { data: info }] = await Promise.all([
    db.from("barbershop_billing_accounts").select("platform_subscription_id, platform_billing_status, platform_fee_synced_cents").eq("barbershop_id", shopId).single(),
    db.rpc("shop_fee_info", { p_barbershop_id: shopId }),
  ]);
  if (!acc?.platform_subscription_id || !["pending", "active", "overdue"].includes(acc.platform_billing_status)) return false;
  const f = info as { platform_monthly_fee_cents: number; platform_billing_state: string };
  if (f.platform_billing_state === "exempt") return false; // Cortesia: a assinatura é cancelada à parte
  const amount = f.platform_monthly_fee_cents;
  if (acc.platform_fee_synced_cents === amount) return false;
  await updateSubscriptionValue(acc.platform_subscription_id, reais(amount));
  await db.from("payments").update({ amount_cents: amount })
    .eq("barbershop_id", shopId).eq("kind", "saas_fee").in("status", ["pending", "overdue"]);
  const { error } = await db.rpc("mark_platform_fee_synced", { p_barbershop_id: shopId, p_cents: amount });
  if (error) throw error;
  return true;
}

/** Cron/webhook: leva ao Asaas o valor novo de toda mensalidade que mudou. */
export async function syncPlatformFees() {
  const { data, error } = await createAdminClient().rpc("platform_fees_to_sync");
  if (error) throw error;
  let n = 0;
  for (const row of (data ?? []) as { barbershop_id: string }[]) {
    try { if (await applyMonthlyFeeToAsaas(row.barbershop_id)) n++; }
    catch (e) { console.error("sync platform fee", row.barbershop_id, e); }
  }
  return n;
}
