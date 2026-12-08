"use server";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { findAdminByUsername } from "@/lib/admin-auth";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

const GENERIC = "Usuário ou senha inválidos.";

export async function adminSignIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await findAdminByUsername(String(fd.get("username") ?? ""));
  if (!admin?.email) return { error: GENERIC };
  if (admin.must_set_password) redirect("/admin/primeiro-acesso");

  const { error } = await createClient().auth.signInWithPassword({ email: admin.email, password: String(fd.get("password") ?? "") });
  if (error) return { error: GENERIC };
  redirect("/admin");
}
