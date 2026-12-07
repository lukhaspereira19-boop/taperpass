"use client";
import { saveService } from "@/app/painel/[shopId]/servicos/actions";
import { ActionForm, Check, Field, SubmitButton } from "./action-form";

export type ServiceRow = { id: string; name: string; description: string | null; duration_min: number; price_cents: number; is_active: boolean };

export function ServiceForm({ shopId, service }: { shopId: string; service?: ServiceRow }) {
  return (
    <ActionForm action={saveService} resetOnSuccess={!service}>
      <input type="hidden" name="shopId" value={shopId} />
      {service && <input type="hidden" name="id" value={service.id} />}
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label="Serviço" name="name" defaultValue={service?.name} required placeholder="Corte degradê" />
        <Field label="Duração (min)" name="duration_min" type="number" min={5} max={480} step={5} defaultValue={service?.duration_min ?? 30} required />
        <Field label="Preço (R$)" name="price" inputMode="decimal" defaultValue={service ? (service.price_cents / 100).toFixed(2).replace(".", ",") : ""} required placeholder="40,00" />
      </div>
      <Field label="Descrição (opcional)" name="description" defaultValue={service?.description ?? ""} />
      <div className="flex items-center justify-between">
        {service ? <Check label="Ativo (aparece para clientes)" name="is_active" defaultChecked={service.is_active} /> : <span />}
        <SubmitButton size="sm">{service ? "Salvar" : "Adicionar serviço"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
