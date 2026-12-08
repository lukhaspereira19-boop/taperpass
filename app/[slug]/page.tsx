import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { brl, getShopBySlug } from "@/lib/shop";

export const dynamic = "force-dynamic"; // preços, plano e bloqueio sempre atualizados

export default async function ShopPage({ params }: { params: { slug: string } }) {
  const shop = await getShopBySlug(params.slug);
  if (!shop) notFound();
  const supabase = createClient();
  const [{ data: access }, { data: selling }] = await Promise.all([
    supabase.rpc("platform_access", { p_barbershop_id: shop.id }),
    supabase.rpc("club_selling", { p_barbershop_id: shop.id }),
  ]);
  const [{ data: barbers }, { data: services }, { data: plans }] = await Promise.all([
    supabase.from("barbers").select("id, display_name, photo_url, bio")
      .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order"),
    supabase.from("services").select("id, name, description, duration_min, price_cents")
      .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order"),
    shop.subscriptions_unlocked_at
      ? supabase.from("subscription_plans").select("id, name, description, price_cents, uses_per_cycle")
          .eq("barbershop_id", shop.id).eq("is_active", true).order("price_cents")
      : Promise.resolve({ data: [] as { id: string; name: string; description: string | null; price_cents: number; uses_per_cycle: number | null }[] }),
  ]);

  return (
    <main className="space-y-8 p-4">
      {shop.cover_url && <img src={shop.cover_url} alt="" className="aspect-[2/1] w-full rounded-xl object-cover" />}
      {shop.description && <p className="text-muted-foreground">{shop.description}</p>}
      {access ? (
        <Button asChild size="lg" className="h-12 w-full font-condensed text-base font-bold uppercase tracking-wider">
          <Link href={`/${shop.slug}/agendar`}>Agendar horário</Link>
        </Button>
      ) : (
        <p className="rounded-xl border-2 border-dashed p-4 text-center text-sm text-muted-foreground">
          Agendamento online indisponível no momento. Fale com a barbearia{shop.phone ? ` pelo ${shop.phone}` : ""}.
        </p>
      )}

      <section className="space-y-3">
        <SectionTitle>Serviços</SectionTitle>
        {services?.map((s) => (
          <div key={s.id} className="flex items-center justify-between border-b pb-3">
            <div>
              <p className="font-medium">{s.name}</p>
              <p className="text-xs text-muted-foreground">{s.duration_min} min</p>
            </div>
            <span className="font-semibold text-brand-blue dark:text-white">{brl(s.price_cents)}</span>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <SectionTitle>Barbeiros</SectionTitle>
        <div className="grid grid-cols-3 gap-3">
          {barbers?.map((b) => (
            <Link key={b.id} href={`/${shop.slug}/agendar?barber=${b.id}`} className="text-center">
              <img src={b.photo_url ?? "/icons/icon-192.png"} alt="" className="mx-auto h-20 w-20 rounded-full bg-muted object-cover ring-2 ring-brand-ink ring-offset-2" />
              <p className="mt-1 text-sm">{b.display_name}</p>
            </Link>
          ))}
        </div>
      </section>

      {!!plans?.length && (
        <section className="space-y-3">
          <SectionTitle>Clube de assinatura</SectionTitle>
          {plans.map((p) => (
            <Card key={p.id} className="overflow-hidden border-2 border-brand-ink">
              <div className="h-1.5 bg-barber-pole" />
              <CardHeader><CardTitle className="flex items-baseline justify-between">
                <span className="font-condensed uppercase tracking-wide">{p.name}</span>
                <span className="text-brand-red">{brl(p.price_cents)}<small className="text-xs text-muted-foreground">/mês</small></span>
              </CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                {p.uses_per_cycle ? `${p.uses_per_cycle} usos por mês` : "Uso ilimitado"}
                {p.description && <p>{p.description}</p>}
                {!!selling && (
                  <Button asChild className="w-full bg-brand-blue text-white hover:bg-brand-blue/90">
                    <Link href={`/${shop.slug}/assinar/${p.id}`}>Assinar</Link>
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      )}
      {shop.address && <p className="text-sm text-muted-foreground">{shop.address}</p>}
    </main>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-condensed text-lg font-bold uppercase tracking-wider">
      <span className="text-brand-red">★</span>{children}
    </h2>
  );
}
