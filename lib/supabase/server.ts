import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/** Cookie da sessão do Super Admin: separado do app, para os dois logins conviverem no mesmo navegador. */
export const ADMIN_COOKIE = "sb-taperpass-admin";

function make(cookieName?: string) {
  const cookieStore = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(cookieName ? { cookieOptions: { name: cookieName } } : {}),
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // chamado de um Server Component: o middleware renova a sessão
          }
        },
      },
    },
  );
}

// RSC, Route Handlers e Server Actions. Respeita RLS (sessão do usuário do app).
export function createClient() {
  return make();
}

/** Sessão do Super Admin (/admin). Respeita RLS com o usuário admin. */
export function createAdminSessionClient() {
  return make(ADMIN_COOKIE);
}

/** Painel da barbearia: usa a sessão do app; sem ela, a do Super Admin (que pode abrir qualquer barbearia). */
export function createPanelClient() {
  const hasApp = cookies().getAll().some((c) => /^sb-.+-auth-token/.test(c.name) && !c.name.startsWith(ADMIN_COOKIE));
  return hasApp ? createClient() : createAdminSessionClient();
}
