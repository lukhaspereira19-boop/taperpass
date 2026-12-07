"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PoleStripe } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

const PAID = ["received", "confirmed"];

export function PixCheckout(p: {
  paymentId: string; slug: string; initialStatus: string; qrBase64: string | null; copyPaste: string | null;
  invoiceUrl: string | null; allowCard: boolean; holdExpiresAt: string | null; isSubscription: boolean;
  successHref?: string; successText?: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(p.initialStatus);
  const [copied, setCopied] = useState(false);
  const [left, setLeft] = useState<number | null>(null);

  // polling do status (webhook atualiza o banco)
  useEffect(() => {
    if (PAID.includes(status) || status === "cancelled") return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/payments/${p.paymentId}`, { cache: "no-store" });
      if (r.ok) setStatus((await r.json()).status);
    }, 4000);
    return () => clearInterval(t);
  }, [p.paymentId, status]);

  useEffect(() => {
    if (PAID.includes(status)) {
      const t = setTimeout(() => router.replace(p.successHref ?? `/${p.slug}/minha-conta?pago=1`), 1800);
      return () => clearTimeout(t);
    }
  }, [status, p.slug, p.successHref, router]);

  // contagem da reserva
  useEffect(() => {
    if (!p.holdExpiresAt) return;
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(p.holdExpiresAt!).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [p.holdExpiresAt]);

  if (PAID.includes(status)) {
    return (
      <div className="space-y-3 rounded-xl border-2 border-brand-blue p-6 text-center">
        <p className="text-5xl">✅</p>
        <p className="font-condensed text-xl font-bold uppercase tracking-wider">Pagamento confirmado</p>
        <p className="text-sm text-muted-foreground">{p.successText ?? (p.isSubscription ? "Seu clube está ativo." : "Seu horário está garantido.")}</p>
      </div>
    );
  }
  if (status === "cancelled" || status === "refunded") {
    return <p className="rounded-xl border-2 border-brand-red p-4 text-center text-brand-red">Este pagamento foi cancelado. Faça um novo agendamento.</p>;
  }

  const mm = left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : null;

  return (
    <div className="space-y-4">
      {mm && (
        <p className={`text-center text-sm ${left! < 120 ? "font-bold text-brand-red" : "text-muted-foreground"}`}>
          Horário reservado por <span className="font-mono">{mm}</span>
        </p>
      )}
      <div className="overflow-hidden rounded-xl border-2 border-brand-ink dark:border-white">
        <PoleStripe className="h-1.5" />
        <div className="space-y-4 p-4">
          <p className="text-center font-condensed font-bold uppercase tracking-wider">Pague com Pix</p>
          {p.qrBase64
            ? <img src={`data:image/png;base64,${p.qrBase64}`} alt="QR Code Pix" className="mx-auto aspect-square w-56 rounded-lg bg-white p-2" />
            : <p className="text-center text-sm text-muted-foreground">QR Code indisponível. Use a fatura abaixo.</p>}
          {p.copyPaste && (
            <Button className="w-full" onClick={async () => { await navigator.clipboard.writeText(p.copyPaste!); setCopied(true); setTimeout(() => setCopied(false), 2500); }}>
              {copied ? "Código copiado!" : "Copiar código Pix"}
            </Button>
          )}
          <PoleStripe animated className="h-1.5 rounded-full" />
          <p className="text-center text-xs text-muted-foreground">Aguardando pagamento... esta tela atualiza sozinha.</p>
          {p.isSubscription && <p className="text-center text-xs text-muted-foreground">No app do banco, você pode autorizar o Pix Automático para as próximas mensalidades.</p>}
        </div>
      </div>
      {p.allowCard && p.invoiceUrl && (
        <Button asChild variant="outline" className="w-full">
          <a href={p.invoiceUrl} target="_blank" rel="noopener noreferrer">Pagar com cartão de crédito</a>
        </Button>
      )}
    </div>
  );
}
