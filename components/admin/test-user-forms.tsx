"use client";
import { createTestUser, resetTestPassword } from "@/app/admin/(app)/testes/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function CreateTestUserForm() {
  return (
    <ActionForm action={createTestUser} resetOnSuccess className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:space-y-0">
      <Field label="Nome" name="name" placeholder="Ex.: Dono Teste" required />
      <Field label="Login" name="login" placeholder="ex.: dono1" autoCapitalize="none" required />
      <SubmitButton pendingText="Criando...">Criar usuário</SubmitButton>
    </ActionForm>
  );
}

export function ResetTestPasswordForm({ id }: { id: string }) {
  return (
    <ActionForm action={resetTestPassword} className="space-y-1">
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="outline" pendingText="Gerando...">Nova senha</SubmitButton>
    </ActionForm>
  );
}
