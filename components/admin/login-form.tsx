"use client";
import Link from "next/link";
import { adminSignIn } from "@/app/admin/login/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function AdminLoginForm() {
  return (
    <ActionForm action={adminSignIn}>
      <Field label="Usuário" name="username" autoComplete="username" autoCapitalize="none" required />
      <Field label="Senha" name="password" type="password" autoComplete="current-password" required />
      <SubmitButton className="w-full" pendingText="Entrando...">Entrar</SubmitButton>
      <Link href="/admin/primeiro-acesso" className="block text-center text-xs text-muted-foreground underline">Primeiro acesso</Link>
    </ActionForm>
  );
}
