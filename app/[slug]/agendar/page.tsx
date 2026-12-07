import { redirect } from "next/navigation";
import { BookingWizard, type WizardData } from "@/components/booking/booking-wizard";
import { createClient } from "@/lib/supabase/server";
import { getShopBySlug } from "@/lib/shop";
import { addDays, toZonedDate } from "@/lib/tz";

export const dynamic = "force-dynamic";

export default async function AgendarPage({ params, searchParams }: {
  params: { slug: string }; searchParams: { barber?: string };
}) {
  const shop = (await getShopBySlug(params.slug))!;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/${shop.slug}/agendar`);
  const { data: access } = await supabase.rpc("platform_access", { p_barbershop_id: shop.id });
  if (!access) {
    return <main className="p-6 text-center text-muted-foreground">Agendamento online indisponível no momento. Fale com a barbearia.</main>;
  }

  const [{ data: barbers }, { data: services }, { data: links }, { data: sub }, { data: profile }] = await Promise.all([
    supabase.from("barbers").select("id, display_name, photo_url")
      .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order"),
    supabase.from("services").select("id, name, duration_min, price_cents")
      .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order"),
    supabase.from("barber_services").select("barber_id, service_id, barbers!inner(barbershop_id)")
      .eq("barbers.barbershop_id", shop.id),
    supabase.from("customer_subscriptions")
      .select("id, uses_in_period, subscription_plans(uses_per_cycle, plan_services(service_id))")
      .eq("barbershop_id", shop.id).eq("customer_id", user.id).eq("status", "active").maybeSingle(),
    supabase.from("profiles").select("cpf_cnpj").eq("id", user.id).single(),
  ]);

  const plan = sub?.subscription_plans as unknown as
    { uses_per_cycle: number | null; plan_services: { service_id: string }[] } | null;
  const today = toZonedDate(new Date(), shop.timezone);

  const data: WizardData = {
    shop: {
      id: shop.id, slug: shop.slug, timezone: shop.timezone,
      requireDeposit: shop.require_deposit, depositType: shop.deposit_type, depositValue: shop.deposit_value,
      allowPayOnSite: shop.allow_pay_on_site, onlineEnabled: shop.online_payments_enabled,
    },
    needsCpf: !profile?.cpf_cnpj,
    barbers: barbers ?? [],
    services: services ?? [],
    barberServices: (links ?? []).map(({ barber_id, service_id }) => ({ barber_id, service_id })),
    subscription: sub && plan ? {
      serviceIds: plan.plan_services.map((p) => p.service_id),
      remaining: plan.uses_per_cycle === null ? null : Math.max(plan.uses_per_cycle - sub.uses_in_period, 0),
    } : null,
    dates: Array.from({ length: Math.min(shop.booking_window_days, 30) + 1 }, (_, i) => addDays(today, i)),
    initialBarberId: searchParams.barber,
  };

  return <BookingWizard data={data} />;
}
