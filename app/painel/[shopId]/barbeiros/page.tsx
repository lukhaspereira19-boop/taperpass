import { BarberForm, HoursEditor, InviteForm, type BarberRow } from "@/components/dashboard/barber-forms";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { isAdmin, requireMember } from "@/lib/panel";
import { monthOf, shopMonthMetrics, weeklyHours } from "@/lib/shop-metrics";

export const dynamic = "force-dynamic";

export default async function BarbeirosPage({ params, searchParams }: { params: { shopId: string }; searchParams: { novo?: string } }) {
  const { supabase, shop, role, myBarberId } = await requireMember(params.shopId);
  const admin = isAdmin(role);

  let q = supabase.from("barbers").select("id, display_name, photo_url, bio, is_active, user_id")
    .eq("barbershop_id", shop.id).order("is_active", { ascending: false }).order("sort_order");
  if (!admin) q = q.eq("id", myBarberId ?? "00000000-0000-0000-0000-000000000000");
  const { data } = await q;
  const barbers = (data ?? []) as BarberRow[];

  const { data: hours } = await supabase.from("working_hours").select("barber_id, weekday, start_time, end_time")
    .in("barber_id", barbers.map((b) => b.id)).order("weekday").order("start_time");
  const weekly = weeklyHours(hours ?? []);
  const month = monthOf(undefined, shop.timezone);
  const stats = await shopMonthMetrics(shop.id, shop.timezone, month, admin ? null : (myBarberId ?? "00000000-0000-0000-0000-000000000000"));
  const statOf = (id: string) => stats.perBarber.find((x) => x.id === id);
  const hh = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h`;
  const activeCount = barbers.filter((b) => b.is_active).length;
  const teamWeekly = barbers.filter((b) => b.is_active).reduce((s, b) => s + (weekly[b.id] ?? 0), 0);

  return (
    <>
      <PageTitle>{admin ? "Barbeiros" : "Meus horários"}</PageTitle>
      {searchParams.novo && (
        <p className="rounded-xl border-2 border-brand-blue bg-accent p-3 text-sm text-accent-foreground">
          Barbearia criada! Próximos passos: defina os horários abaixo e cadastre seus serviços.
        </p>
      )}
      {admin && barbers.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border-2 bg-background p-3"><p className="text-xs text-muted-foreground">Barbeiros ativos</p><p className="text-2xl font-bold">{activeCount}</p></div>
          <div className="rounded-xl border-2 bg-background p-3"><p className="text-xs text-muted-foreground">Carga semanal da equipe</p><p className="text-2xl font-bold">{hh(teamWeekly)}</p></div>
          <div className="rounded-xl border-2 bg-background p-3"><p className="text-xs text-muted-foreground">Horas atendidas no mês</p><p className="text-2xl font-bold">{hh(stats.totals.booked)}</p></div>
          <div className="rounded-xl border-2 bg-background p-3"><p className="text-xs text-muted-foreground">Ocupação no mês</p><p className="text-2xl font-bold">{stats.totals.occupancy}%</p></div>
        </div>
      )}
      {admin && <Panel title="Novo barbeiro"><BarberForm shopId={shop.id} /></Panel>}
      {!barbers.length && !admin && <p className="text-muted-foreground">Seu usuário ainda não está vinculado a um barbeiro. Peça ao dono.</p>}

      {barbers.map((b) => (
        <Panel key={b.id} className={b.is_active ? undefined : "opacity-60"}>
          <div className="flex items-center gap-3">
            <img src={b.photo_url ?? "/brand/taperpass-emblem-256.png"} alt="" className="h-12 w-12 rounded-full bg-muted object-cover ring-2 ring-brand-ink ring-offset-2" />
            <div>
              <p className="font-condensed text-lg font-bold uppercase tracking-wide">{b.display_name}</p>
              <p className="text-xs text-muted-foreground">{b.user_id ? "Com acesso ao painel" : "Sem acesso ao painel"}{!b.is_active && " · inativo"}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Carga semanal</dt><dd className="text-base font-bold">{hh(weekly[b.id] ?? 0)}</dd></div>
            <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Previstas no mês</dt><dd className="text-base font-bold">{hh(statOf(b.id)?.scheduled ?? 0)}</dd></div>
            <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Agendadas no mês</dt><dd className="text-base font-bold">{hh(statOf(b.id)?.booked ?? 0)}</dd></div>
            <div className="rounded-lg bg-muted/60 p-2"><dt className="text-muted-foreground">Ocupação</dt><dd className="text-base font-bold">{statOf(b.id)?.occupancy ?? 0}%</dd></div>
          </dl>
          <HoursEditor shopId={shop.id} barberId={b.id} initial={(hours ?? []).filter((h) => h.barber_id === b.id)} />
          {admin && (
            <details className="border-t pt-3">
              <summary className="cursor-pointer text-sm text-brand-blue underline">Editar dados</summary>
              <div className="pt-3"><BarberForm shopId={shop.id} barber={b} /></div>
            </details>
          )}
        </Panel>
      ))}

      {admin && (
        <Panel title="Acesso da equipe">
          <p className="text-sm text-muted-foreground">A pessoa precisa ter entrado uma vez com Google no TaperPass.</p>
          <InviteForm shopId={shop.id} barbers={barbers} canInviteManager={role === "owner"} />
        </Panel>
      )}
    </>
  );
}
