"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { currentSuperAdmin } from "@/lib/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { TEST_DEFAULT_PASSWORD, TEST_DOMAIN, isTestEmail, testAuthPassword } from "@/lib/test-users";

const FOREVER = "876000h"; // ~100 anos: bloqueia login e renovação de sessão
const expiry = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const daysOf = (v: FormDataEntryValue | null) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 365 ? n : null; };

async function testUser(id: string) {
  const { data } = await createAdminClient().auth.admin.getUserById(id);
  return data.user?.email && isTestEmail(data.user.email) ? data.user : null;
}

export async function createTestUser(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await currentSuperAdmin())) return { error: "Sem permissão." };
  const name = String(fd.get("name") ?? "").trim().slice(0, 60);
  const login = String(fd.get("login") ?? "").trim().toLowerCase();
  const days = daysOf(fd.get("days"));
  if (!name) return { error: "Informe um nome." };
  if (!/^[a-z0-9._-]{3,30}$/.test(login)) return { error: "Login: 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado." };
  if (!days) return { error: "Validade: de 1 a 365 dias." };

  const email = `${login}@${TEST_DOMAIN}`;
  const { error } = await createAdminClient().auth.admin.createUser({
    email, password: testAuthPassword(TEST_DEFAULT_PASSWORD), email_confirm: true,
    user_metadata: { full_name: name, test_user: true, expires_at: expiry(days) },
  });
  if (error) return { error: error.message.toLowerCase().includes("already") ? "Esse login já existe." : "Não foi possível criar o usuário." };
  revalidatePath("/admin/testes");
  return { ok: true, message: `Criado! E-mail: ${email} · Senha: ${TEST_DEFAULT_PASSWORD} · Vale por ${days} dia(s).` };
}

export async function extendTestUser(_: ActionState, fd: FormData): Promise<ActionState> {
  if (!(await currentSuperAdmin())) return { error: "Sem permissão." };
  const user = await testUser(String(fd.get("id") ?? ""));
  const days = daysOf(fd.get("days"));
  if (!user) return { error: "Usuário de teste não encontrado." };
  if (!days) return { error: "Validade: de 1 a 365 dias." };
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, {
    ban_duration: "none", password: testAuthPassword(TEST_DEFAULT_PASSWORD),
    user_metadata: { ...user.user_metadata, expires_at: expiry(days) },
  });
  if (error) return { error: "Não foi possível renovar." };
  revalidatePath("/admin/testes");
  return { ok: true, message: `Renovado por ${days} dia(s). Senha: ${TEST_DEFAULT_PASSWORD}` };
}

export async function endTestUser(fd: FormData) {
  if (!(await currentSuperAdmin())) return;
  const user = await testUser(String(fd.get("id") ?? ""));
  if (!user) return;
  await createAdminClient().auth.admin.updateUserById(user.id, {
    ban_duration: FOREVER, user_metadata: { ...user.user_metadata, expires_at: new Date().toISOString() },
  });
  revalidatePath("/admin/testes");
}

/** Bloqueia de vez quem já passou da validade (chamado ao abrir a página). */
export async function banExpiredTestUsers(ids: string[]) {
  const db = createAdminClient();
  await Promise.all(ids.map((id) => db.auth.admin.updateUserById(id, { ban_duration: FOREVER })));
}
