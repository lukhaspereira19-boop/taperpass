import { redirect } from "next/navigation";
import Link from "next/link";
import { CancelButton } from "@/components/booking/cancel-button";
import { CancelSubscriptionButton } from "@/components/payments/cancel-subscription";
import { createClient } from "@/lib/supabase/server";
import { brl, getShopBySlug } from "@/lib/shop";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  pending_payment: "Aguardando pagamento", confirmed: "Confirmado", completed: "Concluído",
  cancelled: "Cancelado", no_show: "Não compareceu",
};

const STATUS_COLOR: Record<string, string> = {
  pending_payment: "font-medium text-brand-red", confirmed: "font-medium text-brand-blue",
  completed: "text-foreground", cancelled: "text-muted-foreground line-through", no_show: "text-brand-red",
};

export default async function MinhaContaPage({ params, searchParams }: {
  params: { slug: string }; searchParams: { novo?: string; pago?: string };
}) {
  const shop = (await getShopBySlug(params.slug))!;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/${shop.slug}/minha-conta`);

  const { data: appts } = await supabase
    .from("appointments")
    .select("id, starts_at, status, price_cents, deposit_cents, payment_mode, services(name), barbers(display_name)")
    .eq("barbershop_id", shop.id).eq("customer_id", user.id)
    .order("starts_at", { ascending: false }).limit(30);

  const [{ data: pendingPays }, { data: sub }] = await Promise.all([
    supabase.from("payments").select("id, appointment_id").eq("customer_id", user.id).eq("barbershop_id", shop.id)
      .in("status", ["pending", "overdue"]),
    supabase.from("customer_subscriptions")
      .select("id, status, uses_in_period, current_period_end, cancelled_at, subscription_plans(name, uses_per_cycle)")
      .eq("barbershop_id", shop.id).eq("customer_id", user.id).in("status", ["pending", "active", "past_due"]).maybeSingle(),
  ]);
  const payFor = new Map((pendingPays ?? []).map((p) => [p.appointment_id, p.id]));
  const subPay = (pendingPays ?? []).find((p) => !p.appointment_id);
  const plan = sub?.subscription_plans as unknown as { name: string; uses_per_cycle: number | null } | null;

  const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", {
    timeZone: shop.timezone, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });

  return (
    <main className="space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="font-condensed text-lg font-bold uppercase tracking-wider">Meus agendamentos</h1>
        <form action="/auth/signout" method="post"><button className="text-sm text-muted-foreground">Sair</button></form>
      </div>
      {searchParams.pago && <p className="rounded-md border border-brand-blue/30 bg-accent p-3 text-sm text-accent-foreground">Pagamento confirmado!</p>}
      {sub && plan && (
        <div className="space-y-2 overflow-hidden rounded-xl border-2 border-brand-ink p-0 dark:border-white">
          <div className="h-1.5 bg-barber-pole" />
          <div className="space-y-1 px-4 pb-4 text-sm">
            <p className="font-condensed text-lg font-bold uppercase tracking-wide">{plan.name}</p>
            {sub.status === "active" && (
              <p>{plan.uses_per_cycle ? `${Math.max(plan.uses_per_cycle - sub.uses_in_period, 0)} de ${plan.uses_per_cycle} usos restantes` : "Uso ilimitado"}
                {sub.current_period_end && ` · até ${new Date(sub.current_period_end).toLocaleDateString("pt-BR", { timeZone: shop.timezone })}`}</p>
            )}
            {sub.status === "pending" && <p className="font-medium text-brand-red">Aguardando 1º pagamento</p>}
            {sub.status === "past_due" && <p className="font-medium text-brand-red">Mensalidade em atraso</p>}
            {sub.cancelled_at && <p className="text-muted-foreground">Cancelada: não será renovada.</p>}
            <div className="flex gap-4 pt-1">
              {subPay && <Link className="font-medium text-brand-blue underline" href={`/${shop.slug}/pagamento/${subPay.id}`}>Pagar mensalidade</Link>}
              {!sub.cancelled_at && <CancelSubscriptionButton id={sub.id} />}
            </div>
          </div>
        </div>
      )}
      {searchParams.novo && <p className="rounded-md border border-brand-blue/30 bg-accent p-3 text-sm text-accent-foreground">Agendamento criado!</p>}
      {!appts?.length && <p className="text-sm text-muted-foreground">Nenhum agendamento ainda.</p>}
      {appts?.map((a) => {
        const svc = a.services as unknown as { name: string } | null;
        const brb = a.barbers as unknown as { display_name: string } | null;
        const upcoming = new Date(a.starts_at) > new Date() && ["pending_payment", "confirmed"].includes(a.status);
        return (
          <div key={a.id} className="space-y-1 rounded-lg border p-3 text-sm">
            <div className="flex justify-between font-medium"><span>{svc?.name}</span><span>{brl(a.price_cents)}</span></div>
            <p className="text-muted-foreground">{fmt(a.starts_at)} · {brb?.display_name}</p>
            <p className={STATUS_COLOR[a.status]}>{STATUS[a.status] ?? a.status}{a.status === "pending_payment" && a.deposit_cents > 0 && ` · sinal ${brl(a.deposit_cents)}`}</p>
            <div className="flex gap-4">
              {a.status === "pending_payment" && payFor.get(a.id) && (
                <Link className="font-medium text-brand-blue underline" href={`/${shop.slug}/pagamento/${payFor.get(a.id)}`}>Pagar agora</Link>
              )}
              {upcoming && <CancelButton appointmentId={a.id} />}
            </div>
          </div>
        );
      })}
    </main>
  );
}
