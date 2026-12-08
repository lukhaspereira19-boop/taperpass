/** Usuários de teste: e-mail interno neste domínio + senha. Só para testes da plataforma. */
export const TEST_DOMAIN = "teste.taperpass.app";
export const isTestEmail = (email: string) => email.trim().toLowerCase().endsWith(`@${TEST_DOMAIN}`);
