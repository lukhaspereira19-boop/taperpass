"use client";
import { useState } from "react";
import { saveSettings } from "@/app/painel/[shopId]/configuracoes/actions";
import type { PanelShop } from "@/lib/panel";
import { Panel } from "./section";
import { ActionForm, Check, Field, SelectField, SubmitButton } from "./action-form";

export function SettingsForm({ shop }: { shop: PanelShop }) {
  const [deposit, setDeposit] = useState(shop.require_deposit);
  const [type, setType] = useState(shop.deposit_type);
  return (
    <ActionForm action={saveSettings} className="space-y-6">
      <input type="hidden" name="shopId" value={shop.id} />
      <Panel title="Página pública">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome" name="name" defaultValue={shop.name} required />
          <Field label="Telefone / WhatsApp" name="phone" defaultValue={shop.phone ?? ""} />
          <Field label="Endereço" name="address" defaultValue={shop.address ?? ""} className="sm:col-span-2" />
          <Field label="Descrição" name="description" defaultValue={shop.description ?? ""} className="sm:col-span-2" />
          <Field label="URL do logo" name="logo_url" type="url" defaultValue={shop.logo_url ?? ""} />
          <Field label="URL da capa" name="cover_url" type="url" defaultValue={shop.cover_url ?? ""} />
        </div>
      </Panel>
      <Panel title="Regras da agenda">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Intervalo entre horários" name="slot_interval_min" defaultValue={shop.slot_interval_min}>
            {[10, 15, 20, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
          </SelectField>
          <Field label="Agendar com até (dias)" name="booking_window_days" type="number" min={1} max={180} defaultValue={shop.booking_window_days} />
          <Field label="Antecedência mínima (min)" name="min_notice_min" type="number" min={0} step={15} defaultValue={shop.min_notice_min} />
          <Field label="Cancelamento até (min antes)" name="cancellation_notice_min" type="number" min={0} step={15} defaultValue={shop.cancellation_notice_min} />
        </div>
      </Panel>
      <Panel title="Pagamento e anti-falta">
        <Check label="Aceitar pagamento no local" name="allow_pay_on_site" defaultChecked={shop.allow_pay_on_site} />
        <Check label="Exigir sinal via Pix para reservar" name="require_deposit" checked={deposit} onChange={(e) => setDeposit(e.target.checked)} />
        {deposit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label="Tipo de sinal" name="deposit_type" value={type} onChange={(e) => setType(e.target.value as "percent" | "fixed")}>
              <option value="percent">% do serviço</option>
              <option value="fixed">Valor fixo (R$)</option>
            </SelectField>
            <Field key={type} label={type === "percent" ? "Percentual (%)" : "Valor (R$)"} name="deposit_value" required
              inputMode="decimal" defaultValue={type === "percent" ? shop.deposit_value : (shop.deposit_value / 100).toFixed(2).replace(".", ",")} />
          </div>
        )}
        {!deposit && <>
          <input type="hidden" name="deposit_type" value={shop.deposit_type} />
          <input type="hidden" name="deposit_value" value={shop.deposit_type === "fixed" ? (shop.deposit_value / 100).toFixed(2) : shop.deposit_value} />
        </>}
      </Panel>
      <SubmitButton className="w-full">Salvar ajustes</SubmitButton>
    </ActionForm>
  );
}
