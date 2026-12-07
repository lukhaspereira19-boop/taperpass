"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { subscribe } from "@/app/[slug]/assinar/[planId]/actions";
import { Button } from "@/components/ui/button";
import { formatCpf, isValidCpf } from "@/lib/cpf";

export function SubscribeForm({ planId, slug, needsCpf, priceLabel }: { planId: string; slug: string; needsCpf: boolean; priceLabel: string }) {
  const router = useRouter();
  const [cpf, setCpf] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  const go = () => {
    if (needsCpf && !isValidCpf(cpf)) return setError("Informe um CPF válido.");
    setError(undefined);
    start(async () => {
      const r = await subscribe(planId, needsCpf ? cpf : undefined);
      if (r.error) setError(r.error);
      else router.push(`/${slug}/pagamento/${r.paymentId}`);
    });
  };

  return (
    <div className="space-y-3">
      {needsCpf && (
        <label className="block space-y-1 text-sm">
          <span className="font-medium">CPF</span>
          <input inputMode="numeric" value={cpf} onChange={(e) => setCpf(formatCpf(e.target.value))} placeholder="000.000.000-00"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
      )}
      {error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{error}</p>}
      <Button size="lg" className="h-12 w-full bg-brand-blue text-white hover:bg-brand-blue/90" disabled={pending} onClick={go}>
        {pending ? "Gerando cobrança..." : `Assinar por ${priceLabel}/mês`}
      </Button>
      <p className="text-center text-xs text-muted-foreground">Pague a 1ª mensalidade com Pix ou cartão. Cancele quando quiser em Minha conta.</p>
    </div>
  );
}
