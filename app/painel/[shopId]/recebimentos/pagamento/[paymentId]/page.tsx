import { notFound } from "next/navigation";
import { PageTitle } from "@/components/dashboard/section";
import { PixCheckout } from "@/components/payments/pix-checkout";
import { brl, requireMember } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function PlatformPaymentPage({ params }: { params: { shopId: string; paymentId: string } }) {
  const { supabase, shop, role } = await requireMember(params.shopId);
  if (role !== "owner") notFound();
  const { data: p } = await supabase.from("payments")
    .select("id, status, amount_cents, pix_qr_code, pix_copy_paste, invoice_url, due_date")
    .eq("id", params.paymentId).eq("barbershop_id", shop.id).eq("kind", "saas_fee").maybeSingle();
  if (!p) notFound();
  return (
    <>
      <PageTitle>Mensalidade TaperPass</PageTitle>
      <p className="text-center text-4xl font-bold">{brl(p.amount_cents)}</p>
      <div className="mx-auto max-w-sm">
        <PixCheckout paymentId={p.id} slug={shop.slug} initialStatus={p.status} qrBase64={p.pix_qr_code} copyPaste={p.pix_copy_paste}
          invoiceUrl={p.invoice_url} allowCard holdExpiresAt={null} isSubscription
          successHref={`/painel/${shop.id}/recebimentos`} successText="Mensalidade paga. Sua agenda online está ativa." />
      </div>
    </>
  );
}
