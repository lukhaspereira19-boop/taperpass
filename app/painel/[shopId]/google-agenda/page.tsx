import { headers } from "next/headers";
import { CalendarPlus } from "lucide-react";
import { CopyLink } from "@/components/dashboard/copy-link";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { feedLinks } from "@/lib/calendar-feed";
import { isAdmin, requireMember } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function GoogleAgendaPage({ params }: { params: { shopId: string } }) {
  const { supabase, shop, role, myBarberId } = await requireMember(params.shopId);
  const h = headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const { data: barbers } = await supabase.from("barbers").select("id, display_name")
    .eq("barbershop_id", shop.id).eq("is_active", true).order("sort_order");

  const rows = [
    ...(isAdmin(role) ? [{ key: "all", title: "Agenda completa da barbearia", sub: "Todos os barbeiros juntos" }] : []),
    ...(barbers ?? []).filter((b) => isAdmin(role) || b.id === myBarberId)
      .map((b) => ({ key: b.id as string, title: b.display_name as string, sub: "Só os horários deste barbeiro" })),
  ];

  return (
    <>
      <PageTitle>Google Agenda</PageTitle>
      <Panel title="Como funciona">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Clique em <b className="text-foreground">Adicionar ao Google Agenda</b> na agenda que quer acompanhar.</li>
          <li>O Google Agenda abre e pergunta se quer adicionar. Confirme.</li>
          <li>Pronto: os agendamentos do TaperPass aparecem no seu Google Agenda, no celular e no computador.</li>
        </ol>
        <p className="text-xs text-muted-foreground">
          O Google atualiza essas agendas sozinho, mas pode levar algumas horas para mostrar um horário novo. No TaperPass a agenda é sempre em tempo real.
          No iPhone ou no Outlook, use <b>Copiar link</b> e adicione como "calendário por URL". Não compartilhe o link: quem tiver ele vê os horários.
        </p>
      </Panel>
      <Panel title="Agendas disponíveis">
        <ul className="divide-y rounded-lg border">
          {rows.map((r) => {
            const links = feedLinks(origin, shop.id, r.key);
            return (
              <li key={r.key} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{r.title}</p>
                  <p className="text-xs text-muted-foreground">{r.sub}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={links.google} target="_blank" rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                    <CalendarPlus className="h-4 w-4" aria-hidden /> Adicionar ao Google Agenda
                  </a>
                  <CopyLink url={links.url} />
                </div>
              </li>
            );
          })}
          {rows.length === 0 && <li className="p-4 text-sm text-muted-foreground">Nenhum barbeiro ativo ainda.</li>}
        </ul>
      </Panel>
    </>
  );
}
