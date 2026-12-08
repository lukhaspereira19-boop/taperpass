"use server";
import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { findAdminByUsername } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** 1º acesso: define a senha. Exige o código ADMIN_SETUP_TOKEN (só quem tem o .env sabe). */
export async function setFirstPassword(_: ActionState, fd: FormData): Promise<ActionState> {
  const token = process.env.ADMIN_SETUP_TOKEN ?? "";
  const password = String(fd.get("password") ?? "");
  if (password.length < 10) return { error: "A senha precisa de pelo menos 10 caracteres." };
  if (password !== String(fd.get("confirm") ?? "")) return { error: "As senhas não conferem." };

  const admin = await findAdminByUsername(String(fd.get("username") ?? ""));
  if (!token || !admin?.email || !admin.must_set_password || !sameSecret(String(fd.get("code") ?? ""), token)) {
    return { error: "Dados inválidos ou primeiro acesso já realizado." };
  }

  const db = createAdminClient();
  const { error } = await db.auth.admin.updateUserById(admin.id, { password });
  if (error) return { error: "Não foi possível definir a senha." };
  await db.from("profiles").update({ must_set_password: false }).eq("id", admin.id);

  await createClient().auth.signInWithPassword({ email: admin.email, password });
  redirect("/admin");
}
