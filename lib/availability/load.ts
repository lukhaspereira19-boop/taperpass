import "server-only";
import { createClient } from "@/lib/supabase/server";
import { addDays, zonedToUtc } from "@/lib/tz";
import { computeSlots, type Slot } from "./engine";

export class AvailabilityError extends Error {
  constructor(public code: "NOT_FOUND" | "SERVICE_NOT_OFFERED", msg?: string) { super(msg ?? code); }
}

/** Carrega dados públicos (RLS) e calcula os slots. */
export async function getAvailableSlots(p: { barberId: string; serviceId: string; date: string }): Promise<Slot[]> {
  const supabase = createClient();

  const [{ data: barber }, { data: service }, { data: offered }] = await Promise.all([
    supabase
      .from("barbers")
      .select("id, barbershop_id, barbershops!inner(timezone, slot_interval_min, min_notice_min, booking_window_days, is_active)")
      .eq("id", p.barberId).eq("is_active", true).maybeSingle(),
    supabase.from("services").select("id, barbershop_id, duration_min").eq("id", p.serviceId).eq("is_active", true).maybeSingle(),
    supabase.from("barber_services").select("service_id").eq("barber_id", p.barberId),
  ]);

  const shop = barber?.barbershops as unknown as {
    timezone: string; slot_interval_min: number; min_notice_min: number; booking_window_days: number; is_active: boolean;
  } | undefined;
  if (!barber || !service || !shop?.is_active || service.barbershop_id !== barber.barbershop_id) {
    throw new AvailabilityError("NOT_FOUND");
  }
  if (offered?.length && !offered.some((o) => o.service_id === p.serviceId)) {
    throw new AvailabilityError("SERVICE_NOT_OFFERED");
  }

  const from = zonedToUtc(p.date, "00:00", shop.timezone).toISOString();
  const to = zonedToUtc(addDays(p.date, 1), "00:00", shop.timezone).toISOString();

  const [{ data: hours, error: e1 }, { data: busy, error: e2 }] = await Promise.all([
    supabase.from("working_hours").select("weekday, start_time, end_time").eq("barber_id", p.barberId),
    supabase.rpc("barber_busy_ranges", { p_barber_id: p.barberId, p_from: from, p_to: to }),
  ]);
  if (e1 || e2) throw e1 ?? e2;

  return computeSlots({
    date: p.date,
    timezone: shop.timezone,
    workingHours: hours ?? [],
    busy: busy ?? [],
    durationMin: service.duration_min,
    slotIntervalMin: shop.slot_interval_min,
    minNoticeMin: shop.min_notice_min,
    bookingWindowDays: shop.booking_window_days,
  });
}
