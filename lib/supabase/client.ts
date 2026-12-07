import { createBrowserClient } from "@supabase/ssr";

// Tipagem: `supabase gen types typescript --project-id <id> > types/database.types.ts`
// e passe <Database> aos createXClient quando gerar.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
