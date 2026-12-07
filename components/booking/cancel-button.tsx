"use client";
import { useState, useTransition } from "react";
import { cancelAppointment } from "@/app/[slug]/minha-conta/actions";

export function CancelButton({ appointmentId }: { appointmentId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div>
      <button disabled={pending} className="text-destructive underline disabled:opacity-50"
        onClick={() => start(async () => { const r = await cancelAppointment(appointmentId); if (!r.ok) setError(r.error); })}>
        {pending ? "Cancelando..." : "Cancelar"}
      </button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
