import "server-only";
import { asaas } from "./client";

export type BillingType = "PIX" | "CREDIT_CARD" | "BOLETO" | "UNDEFINED";
export type Split = { walletId: string; percentualValue?: number; fixedValue?: number }[];

export type AsaasPayment = {
  id: string; status: string; value: number; netValue?: number; billingType: BillingType;
  dueDate: string; paymentDate?: string | null; confirmedDate?: string | null; clientPaymentDate?: string | null;
  invoiceUrl: string; subscription?: string | null; externalReference?: string | null; customer: string;
};
export type PixQrCode = { encodedImage: string; payload: string; expirationDate: string };

/** Split: (100 - taxa)% do valor LÍQUIDO vai para a barbearia; o restante fica na conta master (TaperPass). */
export function shopSplit(walletId: string, feePercent: number): Split {
  return [{ walletId, percentualValue: Math.round((100 - feePercent) * 10000) / 10000 }];
}

export const createCustomer = (b: { name: string; cpfCnpj: string; email?: string | null; mobilePhone?: string | null; externalReference: string }) =>
  asaas<{ id: string }>("/customers", { method: "POST", body: b });

export const createPayment = (b: {
  customer: string; billingType: BillingType; value: number; dueDate: string;
  description: string; externalReference: string; split: Split;
}) => asaas<AsaasPayment>("/payments", { method: "POST", body: b });

export const getPayment = (id: string) => asaas<AsaasPayment>(`/payments/${id}`);
export const getPixQrCode = (id: string) => asaas<PixQrCode>(`/payments/${id}/pixQrCode`);
export const deletePayment = (id: string) => asaas<{ deleted: boolean }>(`/payments/${id}`, { method: "DELETE" });
export const refundPayment = (id: string) => asaas<AsaasPayment>(`/payments/${id}/refund`, { method: "POST", body: {} });
export const updatePaymentSplit = (id: string, split: Split) =>
  asaas<AsaasPayment>(`/payments/${id}`, { method: "PUT", body: { split } });

export const createSubscription = (b: {
  customer: string; billingType: BillingType; value: number; nextDueDate: string; cycle: "MONTHLY";
  description: string; externalReference: string; split: Split;
}) => asaas<{ id: string; status: string }>("/subscriptions", { method: "POST", body: b });

export const updateSubscriptionSplit = (id: string, split: Split) =>
  asaas<{ id: string }>(`/subscriptions/${id}`, { method: "PUT", body: { split } });
/** Novo valor da assinatura; updatePendingPayments aplica também às cobranças já geradas e não pagas. */
export const updateSubscriptionValue = (id: string, value: number) =>
  asaas<{ id: string }>(`/subscriptions/${id}`, { method: "PUT", body: { value, updatePendingPayments: true } });
export const deleteSubscription = (id: string) => asaas<{ deleted: boolean }>(`/subscriptions/${id}`, { method: "DELETE" });
export const listSubscriptionPayments = (id: string) =>
  asaas<{ data: AsaasPayment[] }>(`/subscriptions/${id}/payments`);

export type SubaccountInput = {
  name: string; email: string; cpfCnpj: string; birthDate?: string; companyType?: "MEI" | "LIMITED" | "INDIVIDUAL" | "ASSOCIATION";
  mobilePhone: string; incomeValue: number; address: string; addressNumber: string; complement?: string;
  province: string; postalCode: string;
};
export const createSubaccount = (b: SubaccountInput) =>
  asaas<{ id: string; walletId: string; apiKey: string }>("/accounts", { method: "POST", body: b });
