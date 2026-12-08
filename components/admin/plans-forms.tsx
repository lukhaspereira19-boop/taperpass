"use client";
import { useState } from "react";
import { saveTiers, savePlatformSettings } from "@/app/admin/(app)/planos/actions";
import { ActionForm, Check, Field, SubmitButton } from "@/components/dashboard/action-form";

export type Settings = {
  fee_1_barber_cents: number; fee_2_barbers_cents: number; fee_3_barbers_cents: number; fee_extra_barber_cents: number; club_fee_per_barber_cents: number; club_fee_min_cents: number;
  subscription_unlock_threshold: number; active_window_days: number;
  warn_days: number; grace_days: number; fee_on_single_payments: boolean;
};
export type Tier = { name: string; min_active: number; max_active: number | null; fee_percent: number };

const reais = (c: number) => (c / 100).toFixed(2).replace(".", ",");

export function PlatformSettingsForm({ s }: { s: Settings }) {
  return (
    <ActionForm action={savePlatformSettings} className="grid gap-4 sm:grid-cols-2 sm:space-y-0">
      <p className="text-sm font-medium sm:col-span-2">Mensalidade de quem usa só agendamento e gestão (por barbeiro ativo)</p>
      <Field label="1 barbeiro (R$)" name="fee_1" inputMode="decimal" defaultValue={reais(s.fee_1_barber_cents)} />
      <Field label="2 barbeiros (R$)" name="fee_2" inputMode="decimal" defaultValue={reais(s.fee_2_barbers_cents)} />
      <Field label="3 barbeiros (R$)" name="fee_3" inputMode="decimal" defaultValue={reais(s.fee_3_barbers_cents)} />
      <Field label="Cada barbeiro acima de 3 (R$)" name="fee_extra" inputMode="decimal" defaultValue={reais(s.fee_extra_barber_cents)} />
      <p className="text-sm font-medium sm:col-span-2">Mensalidade de quem tem o clube liberado (+ % do clube)</p>
      <Field label="Por barbeiro (R$)" name="club_per_barber" inputMode="decimal" defaultValue={reais(s.club_fee_per_barber_cents)} />
      <Field label="Mínimo por mês (R$)" name="club_min" inputMode="decimal" defaultValue={reais(s.club_fee_min_cents)} />
      <p className="text-sm font-medium sm:col-span-2">Clube e atrasos</p>
      <Field label="Clientes ativos para liberar o clube" name="threshold" type="number" min={1} defaultValue={s.subscription_unlock_threshold} />
      <Field label="Cliente ativo = atendido nos últimos (dias)" name="window" type="number" min={1} defaultValue={s.active_window_days} />
      <Field label="Aviso de atraso após (dias)" name="warn" type="number" min={0} defaultValue={s.warn_days} />
      <Field label="Bloquear por atraso após (dias)" name="grace" type="number" min={0} defaultValue={s.grace_days} />
      <div className="flex items-end pb-2"><Check label="Cobrar % também em pagamentos avulsos online" name="fee_on_single" defaultChecked={s.fee_on_single_payments} /></div>
      <div className="sm:col-span-2"><SubmitButton>Salvar regras</SubmitButton></div>
    </ActionForm>
  );
}

export function TiersForm({ tiers }: { tiers: Tier[] }) {
  const [rows, setRows] = useState(tiers.length ? tiers : [{ name: "", min_active: 0, max_active: null, fee_percent: 0 }]);
  const cell = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
  return (
    <ActionForm action={saveTiers}>
      <div className="-mx-4 overflow-x-auto px-4">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr><th className="p-1">Faixa</th><th className="p-1">De (ativos)</th><th className="p-1">Até (vazio = sem limite)</th><th className="p-1">Taxa %</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="p-1"><input name="name" defaultValue={r.name} className={cell} /></td>
                <td className="p-1"><input name="min" type="number" min={0} defaultValue={r.min_active} className={cell} /></td>
                <td className="p-1"><input name="max" type="number" min={0} defaultValue={r.max_active ?? ""} className={cell} /></td>
                <td className="p-1"><input name="fee" inputMode="decimal" defaultValue={String(r.fee_percent).replace(".", ",")} className={cell} /></td>
                <td className="p-1 text-right">
                  <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-xs text-brand-red underline">Remover</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setRows([...rows, { name: "", min_active: 0, max_active: null, fee_percent: 0 }])}
          className="h-10 rounded-md border-2 px-4 text-sm">+ Adicionar faixa</button>
        <SubmitButton>Salvar faixas</SubmitButton>
      </div>
    </ActionForm>
  );
}
