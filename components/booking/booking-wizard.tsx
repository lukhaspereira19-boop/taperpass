"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { bookAppointment } from "@/app/[slug]/agendar/actions";
import { PoleStripe } from "@/components/brand/logo";
import { formatCpf, isValidCpf } from "@/lib/cpf";
import { cn } from "@/lib/utils";

type PaymentMode = "online" | "on_site" | "subscription";
export type WizardData = {
  shop: {
    id: string; slug: string; timezone: string;
    requireDeposit: boolean; depositType: "percent" | "fixed"; depositValue: number; allowPayOnSite: boolean;
    onlineEnabled: boolean;
  };
  needsCpf: boolean;
  barbers: { id: string; display_name: string; photo_url: string | null }[];
  services: { id: string; name: string; duration_min: number; price_cents: number }[];
  barberServices: { barber_id: string; service_id: string }[];
  subscription: { serviceIds: string[]; remaining: number | null } | null;
  dates: string[];
  initialBarberId?: string;
};
type Slot = { startsAt: string; endsAt: string };

const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STEPS = ["Barbeiro", "Serviço", "Horário", "Pagamento"] as const;

export function BookingWizard({ data }: { data: WizardData }) {
  const router = useRouter();
  const { shop } = data;
  const tz = shop.timezone;
  const [barberId, setBarberId] = useState(
    data.barbers.some((b) => b.id === data.initialBarberId) ? data.initialBarberId! : "",
  );
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState(data.dates[0]);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [cpf, setCpf] = useState("");
  const [pending, startTransition] = useTransition();

  const step = !barberId ? 0 : !serviceId ? 1 : !slot ? 2 : 3;
  const service = data.services.find((s) => s.id === serviceId);
  const barber = data.barbers.find((b) => b.id === barberId);

  const servicesForBarber = useMemo(() => {
    const ids = data.barberServices.filter((l) => l.barber_id === barberId).map((l) => l.service_id);
    return ids.length ? data.services.filter((s) => ids.includes(s.id)) : data.services;
  }, [barberId, data.barberServices, data.services]);

  useEffect(() => {
    if (!barberId || !serviceId) return;
    const ctrl = new AbortController();
    setSlots(null);
    setSlot(null);
    fetch(`/api/availability?barberId=${barberId}&serviceId=${serviceId}&date=${date}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => setSlots(j.slots ?? []))
      .catch((e) => e.name !== "AbortError" && setSlots([]));
    return () => ctrl.abort();
  }, [barberId, serviceId, date, reload]);

  const depositActive = shop.requireDeposit && shop.onlineEnabled;
  const deposit = service && depositActive
    ? shop.depositType === "percent"
      ? Math.ceil((service.price_cents * shop.depositValue) / 100)
      : Math.min(shop.depositValue, service.price_cents)
    : 0;
  const canUseSub = !!(service && data.subscription?.serviceIds.includes(service.id)
    && (data.subscription.remaining === null || data.subscription.remaining > 0));

  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleTimeString("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const fmtDay = (d: string) => {
    const dt = new Date(`${d}T12:00:00Z`);
    return {
      wd: dt.toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", ""),
      day: dt.getUTCDate(),
    };
  };

  const paysOnline = (mode: PaymentMode) => mode === "online" || (mode === "on_site" && depositActive);

  function confirm(mode: PaymentMode) {
    if (!slot) return;
    setError(null);
    if (paysOnline(mode) && data.needsCpf && !isValidCpf(cpf)) {
      setError("Informe um CPF válido para pagar via Pix/cartão.");
      return;
    }
    startTransition(async () => {
      const r = await bookAppointment({
        barbershopId: shop.id, barberId, serviceId, startsAt: slot.startsAt, paymentMode: mode,
        cpf: paysOnline(mode) && data.needsCpf ? cpf : undefined,
      });
      if (!r.ok) {
        setError(r.error);
        setSlot(null);
        setReload((n) => n + 1);            // horário pode ter sido tomado: recarrega slots
        return;
      }
      router.push(r.paymentId ? `/${shop.slug}/pagamento/${r.paymentId}` : `/${shop.slug}/minha-conta?novo=${r.appointmentId}`);
    });
  }

  return (
    <main className="space-y-6 p-4">
      <ol className="flex gap-2 text-xs">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("flex-1 space-y-1 font-condensed uppercase tracking-wide", i <= step ? "font-bold text-foreground" : "text-muted-foreground")}>
            <div className={cn("h-1.5 rounded-full", i < step ? "bg-brand-ink dark:bg-white" : i === step ? "bg-barber-pole animate-pole" : "bg-muted")} />
            {s}
          </li>
        ))}
      </ol>

      {/* 1. Barbeiro */}
      <section className="space-y-2">
        <h2 className="font-condensed font-bold uppercase tracking-wider">Barbeiro {barber && <Edit onClick={() => { setBarberId(""); setServiceId(""); }} />}</h2>
        {!barberId ? (
          <div className="grid grid-cols-3 gap-3">
            {data.barbers.map((b) => (
              <button key={b.id} onClick={() => setBarberId(b.id)} className="rounded-lg border-2 p-2 text-center transition hover:border-brand-blue">
                <img src={b.photo_url ?? "/icons/icon-192.png"} alt="" className="mx-auto h-16 w-16 rounded-full bg-muted object-cover" />
                <span className="mt-1 block text-sm">{b.display_name}</span>
              </button>
            ))}
          </div>
        ) : <p className="text-sm">{barber?.display_name}</p>}
      </section>

      {/* 2. Serviço */}
      {barberId && (
        <section className="space-y-2">
          <h2 className="font-condensed font-bold uppercase tracking-wider">Serviço {service && <Edit onClick={() => setServiceId("")} />}</h2>
          {!serviceId ? servicesForBarber.map((s) => (
            <button key={s.id} onClick={() => setServiceId(s.id)} className="flex w-full justify-between rounded-lg border-2 p-3 text-left transition hover:border-brand-blue">
              <span>{s.name}<span className="block text-xs text-muted-foreground">{s.duration_min} min</span></span>
              <span className="font-semibold text-brand-blue dark:text-white">{brl(s.price_cents)}</span>
            </button>
          )) : <p className="text-sm">{service?.name} · {brl(service!.price_cents)}</p>}
        </section>
      )}

      {/* 3. Data / hora */}
      {serviceId && (
        <section className="space-y-3">
          <h2 className="font-condensed font-bold uppercase tracking-wider">Data e horário</h2>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {data.dates.map((d) => {
              const f = fmtDay(d);
              return (
                <button key={d} onClick={() => setDate(d)}
                  className={cn("min-w-14 rounded-lg border px-2 py-2 text-center text-sm", d === date ? "border-brand-ink bg-brand-ink text-white dark:border-white dark:bg-white dark:text-brand-ink" : "hover:border-brand-blue")}>
                  <span className="block text-xs capitalize">{f.wd}</span>{f.day}
                </button>
              );
            })}
          </div>
          {slots === null ? <PoleStripe animated className="h-2 rounded-full" />
            : slots.length === 0 ? <p className="text-sm text-muted-foreground">Sem horários nesse dia.</p>
            : (
              <div className="grid grid-cols-4 gap-2">
                {slots.map((s) => (
                  <button key={s.startsAt} onClick={() => setSlot(s)}
                    className={cn("rounded-md border py-2 text-sm", slot?.startsAt === s.startsAt ? "border-brand-blue bg-brand-blue text-white" : "hover:border-brand-blue")}>
                    {fmtTime(s.startsAt)}
                  </button>
                ))}
              </div>
            )}
        </section>
      )}

      {/* 4. Pagamento */}
      {slot && service && (
        <section className="space-y-3 overflow-hidden rounded-xl border-2 border-brand-ink p-4 dark:border-white">
          <p className="text-sm">
            {service.name} com {barber?.display_name}<br />
            <strong>{fmtDay(date).wd} {fmtDay(date).day}, {fmtTime(slot.startsAt)}</strong>
          </p>
          {data.needsCpf && (shop.onlineEnabled) && (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">CPF (obrigatório para Pix/cartão)</span>
              <input inputMode="numeric" value={cpf} onChange={(e) => setCpf(formatCpf(e.target.value))} placeholder="000.000.000-00"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
          )}
          {error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
          {canUseSub && (
            <Button className="h-12 w-full bg-brand-blue text-white hover:bg-brand-blue/90" disabled={pending} onClick={() => confirm("subscription")}>
              Usar minha assinatura{data.subscription?.remaining != null && ` (${data.subscription.remaining} restantes)`}
            </Button>
          )}
          {shop.onlineEnabled && (
            <Button className="w-full" variant={canUseSub ? "outline" : "default"} disabled={pending} onClick={() => confirm("online")}>
              Pagar agora (Pix ou cartão) · {brl(service.price_cents)}
            </Button>
          )}
          {(shop.allowPayOnSite || depositActive) && (
            <Button className="w-full" variant={!shop.onlineEnabled && !canUseSub ? "default" : "outline"} disabled={pending} onClick={() => confirm("on_site")}>
              {depositActive ? `Sinal de ${brl(deposit)} via Pix, resto no local` : "Pagar no local"}
            </Button>
          )}
        </section>
      )}
    </main>
  );
}

function Edit({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="ml-2 font-sans text-xs font-normal normal-case tracking-normal text-brand-blue underline">alterar</button>;
}
