import { NextResponse, type NextRequest } from "next/server";
import { validFeedToken } from "@/lib/calendar-feed";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
// linhas do iCalendar com no máximo 75 octetos
const fold = (line: string) => {
  const out: string[] = []; let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
};
const STATUS: Record<string, string> = { pending_payment: "Aguardando pagamento", confirmed: "Confirmado", completed: "Concluído" };

/** Feed .ics da agenda (Google Agenda, Apple, Outlook): /api/agenda/<barbearia>?b=<all|barbeiro>&t=<token> */
export async function GET(req: NextRequest, { params }: { params: { shopId: string } }) {
  const barber = req.nextUrl.searchParams.get("b") ?? "all";
  const token = req.nextUrl.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(params.shopId) || !(barber === "all" || /^[0-9a-f-]{36}$/.test(barber)) || !validFeedToken(params.shopId, barber, token)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const db = createAdminClient();
  const { data: shop } = await db.from("barbershops").select("name, address").eq("id", params.shopId).maybeSingle();
  if (!shop) return new NextResponse("Not found", { status: 404 });

  let q = db.from("appointments")
    .select("id, starts_at, ends_at, status, notes, updated_at, services(name), barbers(display_name), profiles(full_name, phone)")
    .eq("barbershop_id", params.shopId)
    .in("status", ["pending_payment", "confirmed", "completed"])
    .gte("starts_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .lte("starts_at", new Date(Date.now() + 180 * 86_400_000).toISOString())
    .order("starts_at").limit(2000);
  if (barber !== "all") q = q.eq("barber_id", barber);
  const { data } = await q;

  type Row = { id: string; starts_at: string; ends_at: string; status: string; notes: string | null; updated_at: string;
    services: { name: string } | null; barbers: { display_name: string } | null; profiles: { full_name: string | null; phone: string | null } | null };
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TaperPass//Agenda//PT-BR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${shop.name} · TaperPass`)}`, "X-WR-TIMEZONE:America/Sao_Paulo",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const a of (data ?? []) as unknown as Row[]) {
    const client = a.profiles?.full_name ?? "Cliente";
    const desc = [`Barbeiro: ${a.barbers?.display_name ?? "-"}`, `Cliente: ${client}`, a.profiles?.phone ? `Telefone: ${a.profiles.phone}` : null,
      `Status: ${STATUS[a.status] ?? a.status}`, a.notes ? `Obs.: ${a.notes}` : null].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:${a.id}@taperpass`, `DTSTAMP:${stamp(a.updated_at)}`, `LAST-MODIFIED:${stamp(a.updated_at)}`,
      `DTSTART:${stamp(a.starts_at)}`, `DTEND:${stamp(a.ends_at)}`,
      fold(`SUMMARY:${esc(`${a.services?.name ?? "Atendimento"} · ${client}${barber === "all" && a.barbers ? ` (${a.barbers.display_name})` : ""}`)}`),
      fold(`DESCRIPTION:${esc(desc)}`), ...(shop.address ? [fold(`LOCATION:${esc(shop.address)}`)] : []),
      `STATUS:${a.status === "pending_payment" ? "TENTATIVE" : "CONFIRMED"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new NextResponse(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": 'inline; filename="agenda.ics"' },
  });
}
