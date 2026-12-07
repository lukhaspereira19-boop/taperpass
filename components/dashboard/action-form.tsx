"use client";
import { useEffect, useRef } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ActionState = { ok?: boolean; error?: string; message?: string } | null;
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Form ligado a Server Action com feedback de erro/sucesso. */
export function ActionForm({ action, children, className, resetOnSuccess }: {
  action: Action; children: React.ReactNode; className?: string; resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useFormState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={cn("space-y-3", className)}>
      {children}
      {state?.error && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{state.error}</p>}
      {state?.ok && state.message && <p className="rounded-md bg-accent p-2 text-sm text-accent-foreground">{state.message}</p>}
    </form>
  );
}

export function SubmitButton({ children, pendingText = "Salvando...", ...p }: ButtonProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} {...p}>{pending ? pendingText : children}</Button>;
}

/** Campo com rótulo (input nativo estilizado como shadcn) */
export function Field({ label, hint, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className={cn("block space-y-1 text-sm", className)}>
      <span className="font-medium">{label}</span>
      <input {...p} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" />
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function SelectField({ label, children, className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className={cn("block space-y-1 text-sm", className)}>
      <span className="font-medium">{label}</span>
      <select {...p} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {children}
      </select>
    </label>
  );
}

export function Check({ label, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" {...p} className="h-4 w-4 accent-[hsl(var(--brand-blue))]" />
      {label}
    </label>
  );
}
