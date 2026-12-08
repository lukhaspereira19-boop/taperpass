"use client";
import { changeMyPassword, createCollaborator, saveMyName } from "@/app/admin/(app)/configuracoes/actions";
import { ActionForm, Field, SubmitButton } from "@/components/dashboard/action-form";

export function MyNameForm({ name }: { name: string }) {
  return (
    <ActionForm action={saveMyName} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end sm:space-y-0">
      <Field label="Nome" name="name" defaultValue={name} required />
      <SubmitButton>Salvar</SubmitButton>
    </ActionForm>
  );
}

export function ChangePasswordForm() {
  return (
    <ActionForm action={changeMyPassword} resetOnSuccess className="grid gap-3 sm:grid-cols-3">
      <Field label="Senha atual" name="current" type="password" autoComplete="current-password" required />
      <Field label="Nova senha" name="password" type="password" minLength={10} autoComplete="new-password" required hint="Mínimo de 10 caracteres" />
      <Field label="Repita a nova senha" name="confirm" type="password" minLength={10} autoComplete="new-password" required />
      <div className="sm:col-span-3"><SubmitButton pendingText="Trocando...">Trocar senha</SubmitButton></div>
    </ActionForm>
  );
}

export function CreateCollaboratorForm() {
  return (
    <ActionForm action={createCollaborator} resetOnSuccess className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:space-y-0">
      <Field label="Nome" name="name" placeholder="Ex.: Maria Souza" required />
      <Field label="Usuário de acesso" name="username" placeholder="ex.: maria" autoCapitalize="none" required />
      <SubmitButton pendingText="Criando...">Cadastrar</SubmitButton>
    </ActionForm>
  );
}
