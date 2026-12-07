import { notFound, redirect } from "next/navigation";
import { PixCheckout } from "@/components/payments/pix-checkout";
import { brl, getShopBySlug } from "@/lib/shop";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Row = {
  id: string; kind: "deposit" | "appointment" | "subscription"; status: string; amount_cents: number;
  pix_qr_code: string | null; pix_copy_paste: string | null; invoice_url: string | null;
  appointments: { starts_at: string; hold_expires_at: string | null; services: { name: string } | null } | null;
  customer_subscriptions: { subscription_plans: { name: string } | null } | null;
};

export default async function PagamentoPage({ params }: { params: { slug: string; paymentId: string } }) {
  const shop = (await getShopBySlug(params.slug))!;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/${shop.slug}/pagamento/${params.paymentId}`);

  const { data } = await supabase.from("payments")
    .select("id, kind, status, amount_cents, pix_qr_code, pix_copy_paste, invoice_url, appointments(starts_at, hold_expires_at, services(name)), customer_subscriptions(subscription_plans(name))")
    .eq("id", params.paymentId).eq("barbershop_id", shop.id).maybeSingle();
  if (!data) notFound();
  const p = data as unknown as Row;

  const title = p.kind === "subscription"
    ? `Assinatura ${p.customer_subscriptions?.subscription_plans?.name ?? ""}`
    : `${p.kind === "deposit" ? "Sinal · " : ""}${p.appointments?.services?.name ?? "Agendamento"}`;
  const when = p.appointments?.starts_at
    ? new Date(p.appointments.starts_at).toLocaleString("pt-BR", { timeZone: shop.timezone, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <main className="space-y-5 p-4">
      <div className="space-y-1 text-center">
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">{title}</p>
        <p className="text-4xl font-bold">{brl(p.amount_cents)}</p>
        {when && <p className="text-sm text-muted-foreground">{when}</p>}
      </div>
      <PixCheckout
        paymentId={p.id}
        slug={shop.slug}
        initialStatus={p.status}
        qrBase64={p.pix_qr_code}
        copyPaste={p.pix_copy_paste}
        invoiceUrl={p.invoice_url}
        allowCard={p.kind !== "deposit"}
        holdExpiresAt={p.appointments?.hold_expires_at ?? null}
        isSubscription={p.kind === "subscription"}
      />
    </main>
  );
}
