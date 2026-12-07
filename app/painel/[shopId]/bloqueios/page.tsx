import { BlockForm, DeleteBlock } from "@/components/dashboard/block-forms";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { isAdmin, requireMember } from "@/lib/panel";
import { toZonedDate } from "@/lib/tz";

export const dynamic = "force-dynamic";

export default async function BloqueiosPage({ params }: { params: { shopId: string } }) {
  const { supabase, shop, role, myBarberId } = await requireMember(params.shopId);
  const admin = isAdmin(role);
  const tz = shop.timezone;

  let bq = supabase.from("barbers").select("id, display_name").eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order");
  if (!admin) bq = bq.eq("id", myBarberId ?? "00000000-0000-0000-0000-000000000000");
  const { data: barbers } = await bq;
  const ids = (barbers ?? []).map((b) => b.id);

  const { data: blocks } = await supabase.from("schedule_blocks")
    .select("id, barber_id, starts_at, ends_at, reason")
    .in("barber_id", ids).gte("ends_at", new Date().toISOString()).order("starts_at").limit(100);

  const name = (id: string) => barbers?.find((b) => b.id === id)?.display_name ?? "";
  const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <PageTitle>Bloqueios</PageTitle>
      {!!barbers?.length && (
        <Panel title="Novo bloqueio">
          <BlockForm shopId={shop.id} tz={tz} today={toZonedDate(new Date(), tz)} barbers={barbers} defaultBarberId={myBarberId ?? undefined} />
        </Panel>
      )}
      <Panel title="Próximos bloqueios">
        {!blocks?.length && <p className="text-sm text-muted-foreground">Nenhum bloqueio futuro.</p>}
        <ul className="divide-y">
          {blocks?.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2">
              <div className="text-sm">
                <p className="font-medium">{name(b.barber_id)} {b.reason && <span className="text-muted-foreground">· {b.reason}</span>}</p>
                <p className="text-muted-foreground">{fmt(b.starts_at)} → {fmt(b.ends_at)}</p>
              </div>
              <DeleteBlock shopId={shop.id} id={b.id} />
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
