import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PoleStripe } from "@/components/brand/logo";
import { SubscribeForm } from "@/components/payments/subscribe-form";
import { brl, getShopBySlug } from "@/lib/shop";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AssinarPage({ params }: { params: { slug: string; planId: string } }) {
  const shop = (await getShopBySlug(params.slug))!;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/${shop.slug}/assinar/${params.planId}`);
  const { data: selling } = await supabase.rpc("club_selling", { p_barbershop_id: shop.id });
  if (!selling) notFound();

  const [{ data: plan }, { data: profile }, { data: current }] = await Promise.all([
    supabase.from("subscription_plans").select("id, name, description, price_cents, uses_per_cycle, plan_services(services(name))")
      .eq("id", params.planId).eq("barbershop_id", shop.id).eq("is_active", true).maybeSingle(),
    supabase.from("profiles").select("cpf_cnpj").eq("id", user.id).single(),
    supabase.from("customer_subscriptions").select("id").eq("barbershop_id", shop.id).eq("customer_id", user.id)
      .in("status", ["active", "past_due"]).maybeSingle(),
  ]);
  if (!plan) notFound();
  const services = (plan.plan_services as unknown as { services: { name: string } | null }[]).map((s) => s.services?.name).filter(Boolean);

  return (
    <main className="space-y-5 p-4">
      <div className="overflow-hidden rounded-xl border-2 border-brand-ink dark:border-white">
        <PoleStripe className="h-2" />
        <div className="space-y-3 p-5">
          <p className="font-condensed text-2xl font-bold uppercase tracking-wide">{plan.name}</p>
          <p className="text-3xl font-bold text-brand-red">{brl(plan.price_cents)}<small className="text-sm text-muted-foreground">/mês</small></p>
          <ul className="space-y-1 text-sm">
            <li>★ {plan.uses_per_cycle ? `${plan.uses_per_cycle} atendimentos por mês` : "Atendimentos ilimitados"}</li>
            <li>★ Cobre: {services.join(", ")}</li>
            {plan.description && <li className="text-muted-foreground">{plan.description}</li>}
          </ul>
        </div>
      </div>
      {current
        ? <p className="rounded-xl border-2 border-brand-blue bg-accent p-4 text-sm text-accent-foreground">
            Você já tem uma assinatura ativa aqui. <Link className="underline" href={`/${shop.slug}/minha-conta`}>Ver minha conta</Link>
          </p>
        : <SubscribeForm planId={plan.id} slug={shop.slug} needsCpf={!profile?.cpf_cnpj} priceLabel={brl(plan.price_cents)} />}
    </main>
  );
}
