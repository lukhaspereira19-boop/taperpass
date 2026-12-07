"use client";
import { useState, useTransition } from "react";
import { createBlock, deleteBlock } from "@/app/painel/[shopId]/bloqueios/actions";
import { ActionForm, Check, Field, SelectField, SubmitButton } from "./action-form";

export function BlockForm({ shopId, tz, today, barbers, defaultBarberId }: {
  shopId: string; tz: string; today: string; barbers: { id: string; display_name: string }[]; defaultBarberId?: string;
}) {
  const [allDay, setAllDay] = useState(false);
  return (
    <ActionForm action={createBlock} resetOnSuccess>
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="tz" value={tz} />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Barbeiro" name="barber_id" defaultValue={defaultBarberId ?? barbers[0]?.id} required>
          {barbers.map((b) => <option key={b.id} value={b.id}>{b.display_name}</option>)}
        </SelectField>
        <Field label="Motivo (só a equipe vê)" name="reason" placeholder="Folga, médico, férias..." />
        <Field label="De" name="start_date" type="date" min={today} defaultValue={today} required />
        <Field label="Até" name="end_date" type="date" min={today} hint="Deixe igual para um dia só" />
        {!allDay && <>
          <Field label="Hora início" name="start_time" type="time" step={900} defaultValue="12:00" required />
          <Field label="Hora fim" name="end_time" type="time" step={900} defaultValue="13:00" required />
        </>}
      </div>
      <div className="flex items-center justify-between">
        <Check label="Dia(s) inteiro(s)" name="all_day" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        <SubmitButton size="sm">Bloquear</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function DeleteBlock({ shopId, id }: { shopId: string; id: string }) {
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} className="text-sm text-brand-red underline disabled:opacity-50"
      onClick={() => start(async () => { await deleteBlock(shopId, id); })}>
      {pending ? "Removendo..." : "Remover"}
    </button>
  );
}
