"use server";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { safeNext } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { isExpired, isTestEmail, testAuthPassword } from "@/lib/test-users";

export async function testSignIn(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!isTestEmail(email)) return { error: "Este acesso é só para usuários de teste." };
  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: testAuthPassword(String(fd.get("password") ?? "")) });
  if (error) return { error: error.message.toLowerCase().includes("banned") ? "Este usuário de teste expirou." : "E-mail ou senha inválidos." };
  if (isExpired(data.user?.user_metadata)) {
    await supabase.auth.signOut();
    return { error: "Este usuário de teste expirou." };
  }
  redirect(safeNext(String(fd.get("next") ?? ""), "/painel"));
}
