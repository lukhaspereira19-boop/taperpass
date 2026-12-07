import { addDays, toZonedDate, weekdayOf, zonedToUtc } from "@/lib/tz";

export type WorkingInterval = { weekday: number; start_time: string; end_time: string };
export type BusyRange = { starts_at: string | Date; ends_at: string | Date };

export interface SlotInput {
  date: string;              // YYYY-MM-DD no fuso da barbearia
  timezone: string;
  workingHours: WorkingInterval[];
  busy: BusyRange[];         // appointments ativos + bloqueios (barber_busy_ranges)
  durationMin: number;
  slotIntervalMin: number;
  minNoticeMin: number;
  bookingWindowDays: number;
  now?: Date;
}

export type Slot = { startsAt: string; endsAt: string };

const MIN = 60_000;

/**
 * Slots livres de um barbeiro num dia. Mesmas regras do public.book_appointment
 * (que revalida tudo no banco): grade do dia, alinhamento ao início do turno,
 * serviço cabe inteiro no turno, sem sobrepor busy, antecedência mínima e janela máxima.
 */
export function computeSlots(i: SlotInput): Slot[] {
  const now = i.now ?? new Date();
  const earliest = now.getTime() + i.minNoticeMin * MIN;
  const latest = now.getTime() + i.bookingWindowDays * 24 * 60 * MIN;
  const today = toZonedDate(now, i.timezone);
  if (i.date < today || i.date > addDays(today, i.bookingWindowDays)) return [];

  const busy = i.busy
    .map((b) => ({ s: new Date(b.starts_at).getTime(), e: new Date(b.ends_at).getTime() }))
    .sort((a, b) => a.s - b.s);
  const dur = i.durationMin * MIN;
  const step = i.slotIntervalMin * MIN;
  const wd = weekdayOf(i.date);
  const out: Slot[] = [];

  for (const wh of i.workingHours.filter((w) => w.weekday === wd)) {
    const shiftStart = zonedToUtc(i.date, wh.start_time, i.timezone).getTime();
    const shiftEnd = zonedToUtc(i.date, wh.end_time, i.timezone).getTime();

    for (let t = shiftStart; t + dur <= shiftEnd; t += step) {
      if (t < earliest || t > latest) continue;
      const end = t + dur;
      if (busy.some((b) => t < b.e && end > b.s)) continue;
      out.push({ startsAt: new Date(t).toISOString(), endsAt: new Date(end).toISOString() });
    }
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}
