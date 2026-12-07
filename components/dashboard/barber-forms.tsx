"use client";
import { useState, useTransition } from "react";
import { inviteMember, saveBarber, saveHours, type HourInput } from "@/app/painel/[shopId]/barbeiros/actions";
import { Button } from "@/components/ui/button";
import { ActionForm, Check, Field, SelectField, SubmitButton } from "./action-form";

export type BarberRow = { id: string; display_name: string; photo_url: string | null; bio: string | null; is_active: boolean; user_id: string | null };

export function BarberForm({ shopId, barber }: { shopId: string; barber?: BarberRow }) {
  return (
    <ActionForm action={saveBarber} resetOnSuccess={!barber}>
      <input type="hidden" name="shopId" value={shopId} />
      {barber && <input type="hidden" name="id" value={barber.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome de exibição" name="display_name" defaultValue={barber?.display_name} required />
        <Field label="URL da foto" name="photo_url" type="url" defaultValue={barber?.photo_url ?? ""} placeholder="https://..." />
      </div>
      <Field label="Bio curta (opcional)" name="bio" defaultValue={barber?.bio ?? ""} />
      <div className="flex items-center justify-between">
        {barber ? <Check label="Ativo" name="is_active" defaultChecked={barber.is_active} /> : <span />}
        <SubmitButton size="sm">{barber ? "Salvar" : "Adicionar barbeiro"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const hhmm = (t: string) => t.slice(0, 5);

/** Grade semanal: vários turnos por dia (ex.: manhã e tarde). */
export function HoursEditor({ shopId, barberId, initial }: { shopId: string; barberId: string; initial: HourInput[] }) {
  const [hours, setHours] = useState<HourInput[]>(initial.map((h) => ({ ...h, start_time: hhmm(h.start_time), end_time: hhmm(h.end_time) })));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: boolean; text: string }>();

  const update = (i: number, patch: Partial<HourInput>) => setHours((hs) => hs.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  const add = (weekday: number) => {
    const last = hours.filter((h) => h.weekday === weekday).at(-1);
    setHours((hs) => [...hs, last ? { weekday, start_time: last.end_time, end_time: "19:00" } : { weekday, start_time: "09:00", end_time: "18:00" }]);
  };
  const copyMonToWeek = () => {
    const mon = hours.filter((h) => h.weekday === 1);
    setHours([...hours.filter((h) => h.weekday === 0 || h.weekday === 1), ...[2, 3, 4, 5, 6].flatMap((d) => mon.map((h) => ({ ...h, weekday: d })))]);
  };

  return (
    <div className="space-y-2">
      {DAYS.map((label, d) => {
        const items = hours.map((h, i) => ({ h, i })).filter(({ h }) => h.weekday === d);
        return (
          <div key={d} className="flex flex-wrap items-center gap-2 border-b py-2 last:border-0">
            <span className="w-10 font-condensed font-bold uppercase">{label}</span>
            {!items.length && <span className="text-sm text-muted-foreground">Fechado</span>}
            {items.map(({ h, i }) => (
              <span key={i} className="flex items-center gap-1 rounded-md border px-1">
                <input type="time" step={900} value={h.start_time} onChange={(e) => update(i, { start_time: e.target.value })} className="bg-transparent text-sm" />
                <span className="text-muted-foreground">–</span>
                <input type="time" step={900} value={h.end_time} onChange={(e) => update(i, { end_time: e.target.value })} className="bg-transparent text-sm" />
                <button type="button" aria-label="Remover turno" onClick={() => setHours((hs) => hs.filter((_, j) => j !== i))} className="px-1 text-brand-red">×</button>
              </span>
            ))}
            <button type="button" onClick={() => add(d)} className="text-xs text-brand-blue underline">+ turno</button>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <button type="button" onClick={copyMonToWeek} className="text-xs text-muted-foreground underline">Copiar segunda para ter–sáb</button>
        <Button size="sm" disabled={pending}
          onClick={() => start(async () => { const r = await saveHours(shopId, barberId, hours); setMsg({ ok: !!r?.ok, text: r?.error ?? r?.message ?? "" }); })}>
          {pending ? "Salvando..." : "Salvar horários"}
        </Button>
      </div>
      {msg && <p className={msg.ok ? "text-sm text-brand-blue" : "text-sm text-destructive"}>{msg.text}</p>}
    </div>
  );
}

export function InviteForm({ shopId, barbers, canInviteManager }: { shopId: string; barbers: BarberRow[]; canInviteManager: boolean }) {
  return (
    <ActionForm action={inviteMember} resetOnSuccess>
      <input type="hidden" name="shopId" value={shopId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="E-mail Google" name="email" type="email" required />
        <SelectField label="Papel" name="role" defaultValue="barber">
          <option value="barber">Barbeiro</option>
          {canInviteManager && <option value="manager">Gerente</option>}
        </SelectField>
        <SelectField label="Vincular ao barbeiro" name="barber_id" defaultValue="">
          <option value="">Nenhum</option>
          {barbers.filter((b) => !b.user_id).map((b) => <option key={b.id} value={b.id}>{b.display_name}</option>)}
        </SelectField>
      </div>
      <SubmitButton size="sm">Dar acesso ao painel</SubmitButton>
    </ActionForm>
  );
}
