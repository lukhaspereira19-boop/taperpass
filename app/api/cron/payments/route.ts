import { NextResponse, type NextRequest } from "next/server";
import { cancelPlatformBillingForExemptShops, handleAsaasEvent, syncPlatformFees, voidExpiredHoldCharges, type AsaasEvent } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

// Chamado por Vercel Cron ou pg_cron + pg_net com "Authorization: Bearer $CRON_SECRET"
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const voided = await voidExpiredHoldCharges();
  const platformCancelled = await cancelPlatformBillingForExemptShops();
  const platformSynced = await syncPlatformFees();   // barbeiros ativos / clube mudaram o valor

  // Reprocessa webhooks que falharam (mais antigos que 1 min, até 20 por rodada)
  const db = createAdminClient();
  const { data: failed } = await db.from("asaas_webhook_events").select("id, payload")
    .is("processed_at", null).lt("received_at", new Date(Date.now() - 60_000).toISOString())
    .order("received_at").limit(20);
  let retried = 0;
  for (const e of failed ?? []) {
    try {
      await handleAsaasEvent(e.payload as AsaasEvent);
      await db.from("asaas_webhook_events").update({ processed_at: new Date().toISOString(), error: null }).eq("id", e.id);
      retried++;
    } catch (err) {
      await db.from("asaas_webhook_events").update({ error: String(err) }).eq("id", e.id);
    }
  }
  return NextResponse.json({ voided, platformCancelled, platformSynced, retried, pending: (failed?.length ?? 0) - retried });
}
