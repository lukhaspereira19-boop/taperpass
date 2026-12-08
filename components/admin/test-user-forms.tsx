"use client";
import { createTestUser, extendTestUser } from "@/app/admin/(app)/testes/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function CreateTestUserForm() {
  return (
    <ActionForm action={createTestUser} resetOnSuccess className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end sm:space-y-0">
      <Field label="Nome" name="name" placeholder="Ex.: Dono Teste" required />
      <Field label="Login" name="login" placeholder="ex.: dono1" autoCapitalize="none" required />
      <Field label="Vale por (dias)" name="days" type="number" min={1} max={365} defaultValue={7} required />
      <SubmitButton pendingText="Criando...">Criar usuário</SubmitButton>
    </ActionForm>
  );
}

export function ExtendTestUserForm({ id }: { id: string }) {
  return (
    <ActionForm action={extendTestUser} className="flex flex-wrap items-center gap-2 space-y-0">
      <input type="hidden" name="id" value={id} />
      <input name="days" type="number" min={1} max={365} defaultValue={7} aria-label="Dias"
        className="h-9 w-20 rounded-md border border-input bg-background px-2 text-sm" />
      <SubmitButton size="sm" variant="outline" pendingText="...">Renovar</SubmitButton>
    </ActionForm>
  );
}
