import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Polling da tela de pagamento (RLS: cliente só vê os próprios pagamentos)
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const { data } = await createClient().from("payments").select("status").eq("id", params.id).maybeSingle();
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ status: data.status }, { headers: { "Cache-Control": "no-store" } });
}
