"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { safeNext } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { isExpired, isTestEmail, testAuthPassword } from "@/lib/test-users";

const cleanEmail = (v: FormDataEntryValue | null) => String(v ?? "").trim().toLowerCase();

/** Login por e-mail e senha (vale também para usuários de teste). */
export async function emailSignIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = cleanEmail(fd.get("email"));
  const typed = String(fd.get("password") ?? "");
  const test = isTestEmail(email);
  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: test ? testAuthPassword(typed) : typed });
  if (error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("banned")) return { error: test ? "Este usuário de teste expirou." : "Acesso bloqueado." };
    if (msg.includes("not confirmed")) return { error: "Confirme seu e-mail pelo link que enviamos antes de entrar." };
    return { error: "E-mail ou senha inválidos." };
  }
  if (test && isExpired(data.user?.user_metadata)) {
    await supabase.auth.signOut();
    return { error: "Este usuário de teste expirou." };
  }
  redirect(safeNext(String(fd.get("next") ?? ""), "/painel"));
}

/** Cadastro por e-mail e senha. */
export async function emailSignUp(_: ActionState, fd: FormData): Promise<ActionState> {
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  const email = cleanEmail(fd.get("email"));
  const password = String(fd.get("password") ?? "");
  if (!name) return { error: "Informe seu nome." };
  if (!/^\S+@\S+\.\S+$/.test(email) || isTestEmail(email)) return { error: "Informe um e-mail válido." };
  if (password.length < 8) return { error: "A senha precisa de pelo menos 8 caracteres." };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "As senhas não conferem." };

  const h = headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const next = safeNext(String(fd.get("next") ?? ""), "/painel");
  const supabase = createClient();
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { full_name: name }, emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return { error: error.message.toLowerCase().includes("registered") ? "Este e-mail já tem conta. Use Entrar." : "Não foi possível criar a conta." };
  if (data.session) redirect(next);
  return { ok: true, message: "Conta criada! Enviamos um link para o seu e-mail. Abra o link para confirmar e depois entre aqui." };
}
