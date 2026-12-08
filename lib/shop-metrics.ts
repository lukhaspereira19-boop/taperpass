import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, toZonedDate, weekdayOf, zonedToUtc } from "@/lib/tz";

export const EXPENSE_CATEGORIES: Record<string, string> = {
  aluguel: "Aluguel", produtos: "Produtos", salarios: "Salários e comissões", contas: "Água, luz e internet",
  marketing: "Marketing", equipamentos: "Equipamentos", impostos: "Impostos", outros: "Outros",
};

const hoursOf = (start: string, end: string) => {
  const m = (t: string) => { const [h, mi] = t.split(":").map(Number); return h * 60 + mi; };
  return (m(end) - m(start)) / 60;
};

/** "2026-12" válido ou o mês atual no fuso da barbearia */
export function monthOf(param: string | undefined, tz: string) {
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(param ?? "") ? param! : toZonedDate(new Date(), tz).slice(0, 7);
  const first = `${ym}-01`;
  const [y, m] = ym.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const label = new Date(`${first}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return { ym, first, next, prev, nextYm: next.slice(0, 7), label };
}

/** Carga horária semanal prevista (h) por barbeiro */
export function weeklyHours(rows: { barber_id: string; start_time: string; end_time: string }[]) {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.barber_id] = (out[r.barber_id] ?? 0) + hoursOf(r.start_time, r.end_time);
  return out;
}

type Appt = { barber_id: string; starts_at: string; ends_at: string; status: string; payment_mode: string; payment_status: string; price_cents: number; customer_id: string };

/** Números do mês da barbearia (só dinheiro da barbearia: nada de mensalidade/taxa TaperPass) */
export async function shopMonthMetrics(shopId: string, tz: string, month: ReturnType<typeof monthOf>, onlyBarber?: string | null) {
  const db = createAdminClient();
  const from = zonedToUtc(month.first, "00:00", tz).toISOString();
  const to = zonedToUtc(month.next, "00:00", tz).toISOString();

  let bq = db.from("barbers").select("id, display_name, photo_url, is_active").eq("barbershop_id", shopId).order("sort_order");
  if (onlyBarber) bq = bq.eq("id", onlyBarber);
  const { data: barbers } = await bq;
  const ids = (barbers ?? []).map((b) => b.id as string);

  let aq = db.from("appointments").select("barber_id, starts_at, ends_at, status, payment_mode, payment_status, price_cents, customer_id")
    .eq("barbershop_id", shopId).gte("starts_at", from).lt("starts_at", to).limit(10000);
  if (onlyBarber) aq = aq.eq("barber_id", onlyBarber);
  const [{ data: appts }, { data: hours }, { data: club }, { data: expenses }] = await Promise.all([
    aq,
    db.from("working_hours").select("barber_id, weekday, start_time, end_time").in("barber_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
    onlyBarber ? Promise.resolve({ data: [] as { amount_cents: number; platform_fee_cents: number }[] })
      : db.from("payments").select("amount_cents, platform_fee_cents").eq("barbershop_id", shopId).eq("kind", "subscription")
          .in("status", ["received", "confirmed"]).gte("paid_at", from).lt("paid_at", to),
    onlyBarber ? Promise.resolve({ data: [] as Expense[] })
      : db.from("shop_expenses").select("id, description, category, amount_cents, recurrence, starts_on, ends_on")
          .eq("barbershop_id", shopId).lt("starts_on", month.next),
  ]);

  // horas previstas no mês (dias do mês x horário semanal)
  const byWeekday: Record<string, number[]> = {};
  for (const h of hours ?? []) {
    (byWeekday[h.barber_id] ??= [0, 0, 0, 0, 0, 0, 0])[h.weekday] += hoursOf(h.start_time, h.end_time);
  }
  const days: string[] = [];
  for (let d = month.first; d < month.next; d = addDays(d, 1)) days.push(d);

  const list = (appts ?? []) as Appt[];
  const live = list.filter((a) => a.status !== "cancelled");
  const earned = (a: Appt) => a.payment_mode !== "subscription" && (a.status === "completed" || a.payment_status === "paid");
  const durH = (a: Appt) => (new Date(a.ends_at).getTime() - new Date(a.starts_at).getTime()) / 3_600_000;

  const perBarber = (barbers ?? []).map((b) => {
    const mine = live.filter((a) => a.barber_id === b.id);
    const done = mine.filter((a) => a.status === "completed");
    const revenue = mine.filter(earned).reduce((s, a) => s + a.price_cents, 0);
    const scheduled = days.reduce((s, d) => s + (byWeekday[b.id]?.[weekdayOf(d)] ?? 0), 0);
    const booked = mine.filter((a) => a.status !== "no_show").reduce((s, a) => s + durH(a), 0);
    return {
      id: b.id as string, name: b.display_name as string, photo: b.photo_url as string | null, active: b.is_active as boolean,
      weekly: (byWeekday[b.id] ?? []).reduce((s, x) => s + x, 0),
      scheduled, booked, worked: done.reduce((s, a) => s + durH(a), 0),
      occupancy: scheduled > 0 ? Math.min(100, Math.round((booked / scheduled) * 100)) : 0,
      appointments: done.length, booked_count: mine.length,
      no_show: mine.filter((a) => a.status === "no_show").length,
      club_appointments: done.filter((a) => a.payment_mode === "subscription").length,
      revenue, paid_count: mine.filter(earned).length,
      ticket: mine.filter(earned).length ? Math.round(revenue / mine.filter(earned).length) : 0,
      clients: new Set(done.map((a) => a.customer_id)).size,
    };
  });

  type Expense = { id: string; description: string; category: string; amount_cents: number; recurrence: string; starts_on: string; ends_on: string | null };
  const monthExpenses = ((expenses ?? []) as Expense[]).filter((e) =>
    e.recurrence === "once" ? e.starts_on >= month.first : !e.ends_on || e.ends_on >= month.first);
  const expensesTotal = monthExpenses.reduce((s, e) => s + e.amount_cents, 0);
  const byCategory: Record<string, number> = {};
  for (const e of monthExpenses) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount_cents;

  const servicesRevenue = perBarber.reduce((s, b) => s + b.revenue, 0);
  const clubRevenue = (club ?? []).reduce((s, p) => s + p.amount_cents - (p.platform_fee_cents ?? 0), 0);
  const gross = servicesRevenue + clubRevenue;
  const done = perBarber.reduce((s, b) => s + b.appointments, 0);
  const scheduled = perBarber.reduce((s, b) => s + b.scheduled, 0);
  const booked = perBarber.reduce((s, b) => s + b.booked, 0);

  return {
    perBarber, monthExpenses, byCategory,
    totals: {
      servicesRevenue, clubRevenue, gross, expenses: expensesTotal, net: gross - expensesTotal,
      appointments: done, no_show: perBarber.reduce((s, b) => s + b.no_show, 0),
      ticket: (() => { const n = perBarber.reduce((s, b) => s + b.paid_count, 0); return n ? Math.round(servicesRevenue / n) : 0; })(),
      clients: new Set(live.filter((a) => a.status === "completed").map((a) => a.customer_id)).size,
      scheduled, booked, occupancy: scheduled > 0 ? Math.min(100, Math.round((booked / scheduled) * 100)) : 0,
    },
  };
}
