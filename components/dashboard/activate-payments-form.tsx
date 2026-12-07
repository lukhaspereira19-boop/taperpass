"use client";
import { useState } from "react";
import { activatePayments } from "@/app/painel/[shopId]/recebimentos/actions";
import { onlyDigits } from "@/lib/cpf";
import { ActionForm, Field, SelectField, SubmitButton } from "./action-form";

export function ActivatePaymentsForm({ shopId, shopName }: { shopId: string; shopName: string }) {
  const [doc, setDoc] = useState("");
  const isPj = onlyDigits(doc).length > 11;
  return (
    <ActionForm action={activatePayments}>
      <input type="hidden" name="shopId" value={shopId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome / Razão social" name="name" defaultValue={shopName} required />
        <Field label="CPF ou CNPJ" name="cpfCnpj" value={doc} onChange={(e) => setDoc(e.target.value)} inputMode="numeric" required />
        <Field label="E-mail (acesso ao Asaas)" name="email" type="email" required />
        <Field label="Celular" name="mobilePhone" inputMode="tel" required placeholder="(11) 99999-9999" />
        {isPj
          ? <SelectField label="Tipo de empresa" name="companyType" defaultValue="MEI">
              <option value="MEI">MEI</option><option value="LIMITED">Limitada</option>
              <option value="INDIVIDUAL">Individual</option><option value="ASSOCIATION">Associação</option>
            </SelectField>
          : <Field label="Data de nascimento" name="birthDate" type="date" required />}
        <Field label="Faturamento mensal (R$)" name="incomeValue" inputMode="decimal" required placeholder="15.000,00" />
        <Field label="CEP" name="postalCode" inputMode="numeric" required />
        <Field label="Endereço" name="address" required />
        <Field label="Número" name="addressNumber" required />
        <Field label="Complemento" name="complement" />
        <Field label="Bairro" name="province" required />
      </div>
      <SubmitButton className="w-full" pendingText="Criando conta...">Ativar recebimentos</SubmitButton>
    </ActionForm>
  );
}
