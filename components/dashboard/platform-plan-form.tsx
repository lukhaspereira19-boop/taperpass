"use client";
import { activatePlatformPlan } from "@/app/painel/[shopId]/recebimentos/actions";
import { ActionForm, Field, SubmitButton } from "./action-form";

export function PlatformPlanForm({ shopId, shopName, priceLabel, startsToday }: {
  shopId: string; shopName: string; priceLabel: string; startsToday: boolean;
}) {
  return (
    <ActionForm action={activatePlatformPlan}>
      <input type="hidden" name="shopId" value={shopId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nome / Razão social" name="name" defaultValue={shopName} required />
        <Field label="CPF ou CNPJ" name="cpfCnpj" inputMode="numeric" required />
        <Field label="E-mail para faturas" name="email" type="email" required />
      </div>
      <SubmitButton className="w-full" pendingText="Ativando...">
        {startsToday ? `Assinar e pagar ${priceLabel}` : `Ativar ${priceLabel}/mês (cobra só após o teste)`}
      </SubmitButton>
    </ActionForm>
  );
}
