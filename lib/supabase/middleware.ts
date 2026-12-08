import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const ADMIN_COOKIE = "sb-taperpass-admin"; // igual a lib/supabase/server.ts

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const pending: { name: string; value: string; options: Parameters<typeof response.cookies.set>[2] }[] = [];

  const client = (cookieName?: string) => createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(cookieName ? { cookieOptions: { name: cookieName } } : {}),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          toSet.forEach(({ name, value, options }) => { request.cookies.set(name, value); pending.push({ name, value, options }); });
          response = NextResponse.next({ request });
          pending.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const path = request.nextUrl.pathname;
  const isAdminArea = path.startsWith("/admin");
  const hasAdminCookie = request.cookies.getAll().some((c) => c.name.startsWith(ADMIN_COOKIE));

  // Não remova: renova os tokens e valida no Auth server. Duas sessões independentes: app e Super Admin.
  const { data: { user } } = await client().auth.getUser();
  const adminUser = isAdminArea || (hasAdminCookie && path.startsWith("/painel"))
    ? (await client(ADMIN_COOKIE).auth.getUser()).data.user
    : null;

  // Área Super Admin: login próprio (usuário + senha)
  if (!adminUser && isAdminArea && !/^\/admin\/(login|primeiro-acesso|sair)/.test(path)) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  // Super Admin logado pode abrir o painel de qualquer barbearia sem entrar no app
  const needsAuth = path.startsWith("/painel") || /^\/[^/]+\/(agendar|minha-conta|assinar|pagamento)/.test(path);
  if (!user && needsAuth && !(adminUser && path.startsWith("/painel/"))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}
