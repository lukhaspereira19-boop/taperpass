"use client";
import { useState } from "react";
import { emailSignIn, emailSignUp } from "@/app/entrar/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";
import { cn } from "@/lib/utils";

export function EmailAuth({ next }: { next: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const tab = (m: "in" | "up", label: string) => (
    <button type="button" onClick={() => setMode(m)}
      className={cn("flex-1 rounded-md py-2 text-sm font-semibold", mode === m ? "bg-background shadow" : "text-muted-foreground")}>
      {label}
    </button>
  );
  return (
    <div className="w-full space-y-4 text-left">
      <div className="flex gap-1 rounded-lg bg-muted p-1">{tab("in", "Entrar")}{tab("up", "Criar conta")}</div>
      {mode === "in" ? (
        <ActionForm action={emailSignIn} key="in">
          <input type="hidden" name="next" value={next} />
          <Field label="E-mail" name="email" type="email" autoComplete="username" autoCapitalize="none" required />
          <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
          <SubmitButton className="h-11 w-full" pendingText="Entrando...">Entrar</SubmitButton>
        </ActionForm>
      ) : (
        <ActionForm action={emailSignUp} key="up">
          <input type="hidden" name="next" value={next} />
          <Field label="Nome" name="name" autoComplete="name" required />
          <Field label="E-mail" name="email" type="email" autoComplete="email" autoCapitalize="none" required />
          <Field label="Senha" name="password" type="password" minLength={8} autoComplete="new-password" required hint="Mínimo de 8 caracteres" />
          <Field label="Repita a senha" name="confirm" type="password" minLength={8} autoComplete="new-password" required />
          <p className="text-xs text-muted-foreground">Contas criadas com e-mail passam por aprovação antes do primeiro acesso.</p>
          <SubmitButton className="h-11 w-full" pendingText="Enviando...">Criar conta</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

export function OrDivider() {
  return (
    <div className="flex w-full items-center gap-3 text-xs uppercase tracking-wider text-muted-foreground">
      <span className="h-px flex-1 bg-border" />ou<span className="h-px flex-1 bg-border" />
    </div>
  );
}
