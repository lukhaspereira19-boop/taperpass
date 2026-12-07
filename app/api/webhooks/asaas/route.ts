import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { handleAsaasEvent, type AsaasEvent } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function validToken(received: string | null) {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN ?? "";
  if (!received || !expected) return false;
  const a = Buffer.from(received), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Webhook Asaas (entrega "at least once").
 * 1) valida o header asaas-access-token  2) persiste o evento (id único = idempotência)
 * 3) processa  4) responde 200 sempre que o evento foi persistido; falhas ficam em `error`
 *    e o cron /api/cron/payments reprocessa (evita pausar a fila do Asaas).
 */
export async function POST(req: NextRequest) {
  if (!validToken(req.headers.get("asaas-access-token"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const evt = (await req.json()) as AsaasEvent;
  if (!evt?.id || !evt.event) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const db = createAdminClient();
  const { error: insErr } = await db.from("asaas_webhook_events")
    .upsert({ id: evt.id, event: evt.event, payload: evt }, { onConflict: "id", ignoreDuplicates: true });
  if (insErr) return NextResponse.json({ error: "persist" }, { status: 500 }); // Asaas reenvia

  const { data: row } = await db.from("asaas_webhook_events").select("processed_at").eq("id", evt.id).single();
  if (row?.processed_at) return NextResponse.json({ received: true, duplicate: true });

  try {
    await handleAsaasEvent(evt);
    await db.from("asaas_webhook_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", evt.id);
  } catch (e) {
    console.error("asaas webhook", evt.id, e);
    await db.from("asaas_webhook_events").update({ error: String(e) }).eq("id", evt.id);
  }
  return NextResponse.json({ received: true });
}
