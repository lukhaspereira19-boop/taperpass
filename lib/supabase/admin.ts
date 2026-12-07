import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// service_role: ignora RLS. Usar SÓ em webhooks/jobs (Fase 4). Nunca importar em código cliente.
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
