"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { TEST_DOMAIN, isTestEmail } from "@/lib/test-users";

async function requireSuperAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("is_platform_admin").eq("id", user.id).maybeSingle();
  return !!data?.is_platform_admin;
}

const newPassword = () => randomBytes(9).toString("base64url"); // 12 caracteres

export async function createTestUser(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await requireSuperAdmin())) return { error: "Sem permissão." };
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  const login = String(fd.get("login") ?? "").trim().toLowerCase();
  if (!name) return { error: "Informe um nome." };
  if (!/^[a-z0-9._-]{3,30}$/.test(login)) return { error: "Login: 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado." };

  const email = `${login}@${TEST_DOMAIN}`;
  const password = newPassword();
  const { error } = await createAdminClient().auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: name, test_user: true },
  });
  if (error) return { error: error.message.toLowerCase().includes("already") ? "Esse login já existe." : "Não foi possível criar o usuário." };
  revalidatePath("/admin/testes");
  return { ok: true, message: `Criado! E-mail: ${email} · Senha: ${password} (anote, ela não aparece de novo).` };
}

export async function resetTestPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await requireSuperAdmin())) return { error: "Sem permissão." };
  const id = String(fd.get("id") ?? "");
  const db = createAdminClient();
  const { data } = await db.auth.admin.getUserById(id);
  if (!data.user?.email || !isTestEmail(data.user.email)) return { error: "Só funciona para usuários de teste." };
  const password = newPassword();
  const { error } = await db.auth.admin.updateUserById(id, { password });
  if (error) return { error: "Não foi possível trocar a senha." };
  return { ok: true, message: `Nova senha de ${data.user.email}: ${password}` };
}
