"use client";
import { useState, useTransition } from "react";
import { updateAppointment, type StaffAction } from "@/app/painel/[shopId]/agenda/actions";
import { Button } from "@/components/ui/button";

const LABEL: Record<StaffAction, string> = {
  confirm_deposit: "Sinal recebido", complete: "Concluir", no_show: "Faltou", cancel: "Cancelar",
};

export function AppointmentActions({ shopId, id, status, started }: {
  shopId: string; id: string; status: string; started: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const actions: StaffAction[] =
    status === "pending_payment" ? ["confirm_deposit", "cancel"]
    : status === "confirmed" ? (started ? ["complete", "no_show", "cancel"] : ["complete", "cancel"])
    : [];
  if (!actions.length) return null;

  const run = (a: StaffAction) => {
    if (a === "cancel" && !window.confirm("Cancelar este agendamento?")) return;
    setError(undefined);
    start(async () => { const r = await updateAppointment(shopId, id, a); if (r.error) setError(r.error); });
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <Button key={a} size="sm" disabled={pending} onClick={() => run(a)}
            variant={a === "complete" || a === "confirm_deposit" ? "default" : "outline"}
            className={a === "cancel" || a === "no_show" ? "border-brand-red/40 text-brand-red hover:bg-brand-red/10" : undefined}>
            {LABEL[a]}
          </Button>
        ))}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
