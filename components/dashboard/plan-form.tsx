"use client";
import { savePlan } from "@/app/painel/[shopId]/clube/actions";
import { ActionForm, Check, Field, SubmitButton } from "./action-form";

export type PlanRow = {
  id: string; name: string; description: string | null; price_cents: number; uses_per_cycle: number | null; is_active: boolean;
  plan_services: { service_id: string }[];
};

export function PlanForm({ shopId, services, plan }: { shopId: string; services: { id: string; name: string }[]; plan?: PlanRow }) {
  const covered = new Set(plan?.plan_services.map((p) => p.service_id));
  return (
    <ActionForm action={savePlan} resetOnSuccess={!plan}>
      <input type="hidden" name="shopId" value={shopId} />
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nome do plano" name="name" defaultValue={plan?.name} required placeholder="Clube Corte" />
        <Field label="Preço mensal (R$)" name="price" inputMode="decimal" required
          defaultValue={plan ? (plan.price_cents / 100).toFixed(2).replace(".", ",") : ""} placeholder="89,90" />
        <Field label="Usos por mês" name="uses_per_cycle" type="number" min={1} defaultValue={plan?.uses_per_cycle ?? ""} hint="Vazio = ilimitado" />
      </div>
      <Field label="Descrição" name="description" defaultValue={plan?.description ?? ""} placeholder="4 cortes por mês com qualquer barbeiro" />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Serviços cobertos</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {services.map((s) => <Check key={s.id} label={s.name} name="service_ids" value={s.id} defaultChecked={covered.has(s.id)} />)}
        </div>
      </fieldset>
      <div className="flex items-center justify-between">
        {plan ? <Check label="Ativo (à venda)" name="is_active" defaultChecked={plan.is_active} /> : <span />}
        <SubmitButton size="sm">{plan ? "Salvar plano" : "Criar plano"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
