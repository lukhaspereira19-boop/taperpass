"use server";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { safeNext } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { isTestEmail } from "@/lib/test-users";

export async function testSignIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!isTestEmail(email)) return { error: "Este acesso é só para usuários de teste." };
  const { error } = await createClient().auth.signInWithPassword({ email, password: String(fd.get("password") ?? "") });
  if (error) return { error: "E-mail ou senha inválidos." };
  redirect(safeNext(String(fd.get("next") ?? ""), "/painel"));
}
