"use client";
import { useState, useTransition } from "react";
import { cancelMySubscription } from "@/app/[slug]/minha-conta/actions";

export function CancelSubscriptionButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <span>
      <button disabled={pending} className="text-brand-red underline disabled:opacity-50"
        onClick={() => {
          if (!window.confirm("Cancelar a assinatura? Você continua com os benefícios até o fim do período pago.")) return;
          start(async () => { const r = await cancelMySubscription(id); if (!r.ok) setError(r.error); });
        }}>
        {pending ? "Cancelando..." : "Cancelar assinatura"}
      </button>
      {error && <span className="block text-xs text-destructive">{error}</span>}
    </span>
  );
}
