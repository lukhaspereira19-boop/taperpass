import { PageTitle, Panel } from "@/components/dashboard/section";
import { ServiceForm, type ServiceRow } from "@/components/dashboard/service-form";
import { brl, requireAdmin } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function ServicosPage({ params }: { params: { shopId: string } }) {
  const { supabase, shop } = await requireAdmin(params.shopId);
  const { data } = await supabase.from("services")
    .select("id, name, description, duration_min, price_cents, is_active")
    .eq("barbershop_id", shop.id).order("is_active", { ascending: false }).order("sort_order").order("name");
  const services = (data ?? []) as ServiceRow[];

  return (
    <>
      <PageTitle>Serviços</PageTitle>
      <Panel title="Novo serviço"><ServiceForm shopId={shop.id} /></Panel>
      <div className="space-y-3">
        {services.map((s) => (
          <details key={s.id} className="group rounded-xl border-2 p-4 open:border-brand-blue">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <span className={s.is_active ? "font-medium" : "text-muted-foreground line-through"}>
                {s.name} <span className="text-xs text-muted-foreground">· {s.duration_min} min</span>
              </span>
              <span className="font-semibold text-brand-blue dark:text-white">{brl(s.price_cents)}</span>
            </summary>
            <div className="mt-4 border-t pt-4"><ServiceForm shopId={shop.id} service={s} /></div>
          </details>
        ))}
      </div>
    </>
  );
}
