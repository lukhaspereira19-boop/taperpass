"use client";
import { setFirstPassword } from "@/app/admin/primeiro-acesso/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function FirstAccessForm() {
  return (
    <ActionForm action={setFirstPassword}>
      <Field label="Usuário" name="username" autoComplete="username" autoCapitalize="none" required />
      <Field label="Código de configuração" name="code" type="password" required hint="Valor de ADMIN_SETUP_TOKEN no .env do servidor" />
      <Field label="Nova senha" name="password" type="password" autoComplete="new-password" minLength={10} required />
      <Field label="Confirmar senha" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
      <SubmitButton className="w-full" pendingText="Salvando...">Definir senha e entrar</SubmitButton>
    </ActionForm>
  );
}
