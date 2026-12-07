import Link from "next/link";
import { AppointmentActions } from "@/components/dashboard/appointment-actions";
import { PageTitle } from "@/components/dashboard/section";
import { brl, isAdmin, requireMember } from "@/lib/panel";
import { addDays, toZonedDate, zonedToUtc } from "@/lib/tz";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  pending_payment: { label: "Aguardando pagamento", cls: "border-brand-red text-brand-red" },
  confirmed: { label: "Confirmado", cls: "border-brand-blue text-brand-blue dark:text-white" },
  completed: { label: "Concluído", cls: "border-brand-ink bg-brand-ink text-white dark:bg-white dark:text-brand-ink" },
  cancelled: { label: "Cancelado", cls: "border-muted text-muted-foreground line-through" },
  no_show: { label: "Faltou", cls: "border-brand-red bg-brand-red text-white" },
};
const PAY: Record<string, string> = { online: "Online", on_site: "No local", subscription: "Assinatura" };

type Row = {
  id: string; starts_at: string; ends_at: string; status: string; payment_mode: string; payment_status: string;
  price_cents: number; deposit_cents: number; notes: string | null;
  services: { name: string } | null; barbers: { id: string; display_name: string } | null;
  profiles: { full_name: string | null; phone: string | null; avatar_url: string | null } | null;
};

export default async function AgendaPage({ params, searchParams }: {
  params: { shopId: string }; searchParams: { date?: string; barber?: string; cancelados?: string };
}) {
  const { supabase, shop, role, myBarberId } = await requireMember(params.shopId);
  const tz = shop.timezone;
  const today = toZonedDate(new Date(), tz);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? "") ? searchParams.date! : today;
  const barberFilter = searchParams.barber ?? (!isAdmin(role) && myBarberId ? myBarberId : "all");
  const showCancelled = searchParams.cancelados === "1";

  const { data: barbers } = await supabase.from("barbers").select("id, display_name")
    .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order");

  let q = supabase.from("appointments")
    .select("id, starts_at, ends_at, status, payment_mode, payment_status, price_cents, deposit_cents, notes, services(name), barbers(id, display_name), profiles(full_name, phone, avatar_url)")
    .eq("barbershop_id", shop.id)
    .gte("starts_at", zonedToUtc(date, "00:00", tz).toISOString())
    .lt("starts_at", zonedToUtc(addDays(date, 1), "00:00", tz).toISOString())
    .order("starts_at");
  if (barberFilter !== "all") q = q.eq("barber_id", barberFilter);
  if (!showCancelled) q = q.neq("status", "cancelled");
  const { data } = await q;
  const rows = (data ?? []) as unknown as Row[];

  const link = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams({ date, barber: barberFilter, ...(showCancelled ? { cancelados: "1" } : {}), ...p } as Record<string, string>);
    return `/painel/${shop.id}/agenda?${s}`;
  };
  const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const dayLabel = new Date(`${date}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: "UTC" });
  const now = Date.now();

  return (
    <>
      <PageTitle>Agenda</PageTitle>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={link({ date: addDays(date, -1) })} className="rounded-md border-2 px-3 py-1.5 text-sm">←</Link>
        <Link href={link({ date: today })} className={cn("rounded-md border-2 px-3 py-1.5 text-sm", date === today && "border-brand-ink bg-brand-ink text-white")}>Hoje</Link>
        <Link href={link({ date: addDays(date, 1) })} className="rounded-md border-2 px-3 py-1.5 text-sm">→</Link>
        <span className="ml-1 font-medium first-letter:uppercase">{dayLabel}</span>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {[{ id: "all", display_name: "Todos" }, ...(barbers ?? [])].map((b) => (
          <Link key={b.id} href={link({ barber: b.id })}
            className={cn("whitespace-nowrap rounded-full border-2 px-3 py-1 text-sm",
              barberFilter === b.id ? "border-brand-blue bg-brand-blue text-white" : "hover:border-brand-blue")}>
            {b.display_name}
          </Link>
        ))}
        <Link href={link({ cancelados: showCancelled ? undefined : "1" })} className="whitespace-nowrap px-2 py-1 text-xs text-muted-foreground underline">
          {showCancelled ? "Ocultar cancelados" : "Mostrar cancelados"}
        </Link>
      </div>

      {!rows.length && <p className="rounded-xl border-2 border-dashed p-8 text-center text-muted-foreground">Nenhum agendamento neste dia.</p>}

      <ol className="space-y-3">
        {rows.map((a) => {
          const st = STATUS[a.status] ?? { label: a.status, cls: "" };
          return (
            <li key={a.id} className="flex gap-3 rounded-xl border-2 p-3">
              <div className="w-14 shrink-0 text-center">
                <p className="text-lg font-bold leading-tight">{time(a.starts_at)}</p>
                <p className="text-xs text-muted-foreground">{time(a.ends_at)}</p>
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.profiles?.full_name ?? "Cliente"}</p>
                    <p className="text-sm text-muted-foreground">
                      {a.services?.name} · {a.barbers?.display_name}
                      {a.profiles?.phone && <> · <a className="underline" href={`https://wa.me/55${a.profiles.phone.replace(/\D/g, "")}`}>WhatsApp</a></>}
                    </p>
                  </div>
                  <span className={cn("rounded-full border-2 px-2 py-0.5 text-xs font-medium", st.cls)}>{st.label}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {PAY[a.payment_mode]} · {brl(a.price_cents)}
                  {a.deposit_cents > 0 && ` · sinal ${brl(a.deposit_cents)}${a.payment_status === "deposit_paid" ? " (pago)" : ""}`}
                  {a.payment_status === "paid" && " · pago"}
                </p>
                {a.notes && <p className="text-xs italic">“{a.notes}”</p>}
                <AppointmentActions shopId={shop.id} id={a.id} status={a.status} started={new Date(a.starts_at).getTime() <= now} />
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
