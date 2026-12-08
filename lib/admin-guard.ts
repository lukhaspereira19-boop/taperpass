import "server-only";
import { createAdminSessionClient as createClient } from "@/lib/supabase/server";

/** Retorna o usuário logado se for Super Admin; senão null. Use em toda Server Action do /admin. */
export async function currentSuperAdmin() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("id, email, username, full_name, is_platform_admin").eq("id", user.id).maybeSingle();
  return data?.is_platform_admin ? data : null;
}
