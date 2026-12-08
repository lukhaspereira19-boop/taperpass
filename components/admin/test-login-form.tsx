"use client";
import { testSignIn } from "@/app/entrar-teste/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function TestLoginForm({ next }: { next: string }) {
  return (
    <ActionForm action={testSignIn}>
      <input type="hidden" name="next" value={next} />
      <Field label="E-mail" name="email" type="email" autoComplete="username" autoCapitalize="none" required />
      <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
      <SubmitButton className="w-full" pendingText="Entrando...">Entrar</SubmitButton>
    </ActionForm>
  );
}
