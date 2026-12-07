import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/** Login por usuário: resolve o e-mail interno (service_role, sem expor enumeração ao cliente). */
export async function findAdminByUsername(username: string) {
  const u = username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) return null;
  const { data } = await createAdminClient().from("profiles")
    .select("id, email, is_platform_admin, must_set_password").eq("username", u).maybeSingle();
  return data?.is_platform_admin ? data : null;
}
