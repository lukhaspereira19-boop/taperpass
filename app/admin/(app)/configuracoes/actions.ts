"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { currentSuperAdmin } from "@/lib/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

const ADMIN_DOMAIN = "admin.taperpass.app";
const tempPassword = () => randomBytes(12).toString("base64url").slice(0, 14);

export async function saveMyName(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await currentSuperAdmin();
  if (!me) return { error: "Sem permissão." };
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Informe seu nome." };
  const { error } = await createAdminClient().from("profiles").update({ full_name: name }).eq("id", me.id);
  if (error) return { error: "Não foi possível salvar." };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Nome atualizado." };
}

export async function changeMyPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await currentSuperAdmin();
  if (!me?.email) return { error: "Sem permissão." };
  const current = String(fd.get("current") ?? "");
  const password = String(fd.get("password") ?? "");
  if (password.length < 10) return { error: "A nova senha precisa de pelo menos 10 caracteres." };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "As senhas não conferem." };
  const supabase = createClient();
  const { error: wrong } = await supabase.auth.signInWithPassword({ email: me.email, password: current });
  if (wrong) return { error: "Senha atual incorreta." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "Não foi possível trocar a senha." };
  return { ok: true, message: "Senha alterada." };
}

export async function createCollaborator(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await currentSuperAdmin())) return { error: "Sem permissão." };
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  if (!name) return { error: "Informe o nome." };
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return { error: "Usuário: 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado." };

  const db = createAdminClient();
  const { data: taken } = await db.from("profiles").select("id").eq("username", username).maybeSingle();
  if (taken) return { error: "Esse usuário já existe." };

  const password = tempPassword();
  const { data, error } = await db.auth.admin.createUser({
    email: `${username}@${ADMIN_DOMAIN}`, password, email_confirm: true, user_metadata: { full_name: name },
  });
  if (error || !data.user) return { error: error?.message.toLowerCase().includes("already") ? "Esse usuário já existe." : "Não foi possível criar." };
  const { error: pErr } = await db.from("profiles").upsert({
    id: data.user.id, email: data.user.email, full_name: name, username, is_platform_admin: true, must_set_password: false,
  });
  if (pErr) {
    await db.auth.admin.deleteUser(data.user.id);
    return { error: "Não foi possível criar o perfil." };
  }
  revalidatePath("/admin/configuracoes");
  return { ok: true, message: `Criado! Usuário: ${username} · Senha provisória: ${password} (anote agora, ela não aparece de novo).` };
}

export async function removeCollaborator(fd: FormData) {
  const me = await currentSuperAdmin();
  const id = String(fd.get("id") ?? "");
  if (!me || !id || id === me.id) return;
  const db = createAdminClient();
  await db.from("profiles").update({ is_platform_admin: false }).eq("id", id);
  await db.auth.admin.updateUserById(id, { ban_duration: "876000h" });
  revalidatePath("/admin/configuracoes");
}
