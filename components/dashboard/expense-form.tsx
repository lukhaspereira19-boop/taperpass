"use client";
import { useState } from "react";
import { addExpense } from "@/app/painel/[shopId]/configuracoes/actions";
import { ActionForm, Field, SelectField, SubmitButton } from "./action-form";

const CATS: [string, string][] = [
  ["aluguel", "Aluguel"], ["produtos", "Produtos"], ["salarios", "Salários e comissões"], ["contas", "Água, luz e internet"],
  ["marketing", "Marketing"], ["equipamentos", "Equipamentos"], ["impostos", "Impostos"], ["outros", "Outros"],
];

export function ExpenseForm({ shopId, today }: { shopId: string; today: string }) {
  const [rec, setRec] = useState("monthly");
  return (
    <ActionForm action={addExpense} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.3fr_1fr_1fr_1fr_auto] lg:items-end lg:space-y-0">
      <input type="hidden" name="shopId" value={shopId} />
      <Field label="Descrição" name="description" placeholder="Ex.: Aluguel do salão" required maxLength={80} />
      <SelectField label="Categoria" name="category" defaultValue="outros">
        {CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </SelectField>
      <Field label="Valor (R$)" name="amount" inputMode="decimal" placeholder="0,00" required />
      <SelectField label="Tipo" name="recurrence" value={rec} onChange={(e) => setRec(e.target.value)}>
        <option value="monthly">Todo mês</option>
        <option value="once">Só uma vez</option>
      </SelectField>
      <Field label={rec === "monthly" ? "A partir de" : "Data"} name="date" type="date" defaultValue={today} required />
      <SubmitButton pendingText="Salvando...">Adicionar</SubmitButton>
    </ActionForm>
  );
}
