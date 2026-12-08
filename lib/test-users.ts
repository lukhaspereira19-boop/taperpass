/** Usuários de teste: e-mail interno neste domínio + senha padrão. Só para testes da plataforma. */
export const TEST_DOMAIN = "teste.taperpass.app";
export const TEST_DEFAULT_PASSWORD = "12345";
export const isTestEmail = (email: string) => email.trim().toLowerCase().endsWith(`@${TEST_DOMAIN}`);
/** O Supabase exige no mínimo 6 caracteres: a senha digitada ganha um sufixo fixo só no servidor. */
export const testAuthPassword = (typed: string) => `${typed}#tp-teste`;
export const isExpired = (meta: { expires_at?: string } | null | undefined) =>
  !!meta?.expires_at && new Date(meta.expires_at).getTime() <= Date.now();
