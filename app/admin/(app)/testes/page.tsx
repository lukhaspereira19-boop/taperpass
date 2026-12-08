import { Panel } from "@/components/dashboard/section";
import { CreateTestUserForm, ExtendTestUserForm } from "@/components/admin/test-user-forms";
import { createAdminClient } from "@/lib/supabase/admin";
import { TEST_DEFAULT_PASSWORD, isExpired, isTestEmail } from "@/lib/test-users";
import { banExpiredTestUsers, endTestUser } from "./actions";

const fmt = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export default async function TestUsersPage() {
  const { data } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 });
  const users = (data?.users ?? []).filter((u) => u.email && isTestEmail(u.email))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const toBan = users.filter((u) => isExpired(u.user_metadata) && !u.banned_until).map((u) => u.id);
  if (toBan.length) await banExpiredTestUsers(toBan);

  return (
    <>
      <div>
        <h1 className="font-condensed text-2xl font-bold uppercase tracking-wider">Usuários de teste</h1>
        <p className="text-sm text-muted-foreground">Logins temporários para testar como dono de barbearia ou como cliente.</p>
      </div>
      <Panel title="Criar usuário de teste">
        <p className="text-sm text-muted-foreground">Senha padrão: <strong>{TEST_DEFAULT_PASSWORD}</strong>. Depois da validade, o login para de funcionar.</p>
        <CreateTestUserForm />
      </Panel>
      <Panel title="Como entrar com um usuário de teste">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Abra uma <strong>janela anônima</strong> (ou outro navegador), para não sair da sua conta.</li>
          <li>Acesse <strong>taperpass.vercel.app/entrar-teste</strong> e entre com o e-mail e a senha {TEST_DEFAULT_PASSWORD}.</li>
          <li>Como dono: você cai no painel e cria a barbearia. Como cliente: abra o link da barbearia e agende.</li>
        </ol>
      </Panel>
      <Panel title={`Usuários criados (${users.length})`}>
        {!users.length ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
          <ul className="divide-y text-sm">
            {users.map((u) => {
              const meta = u.user_metadata as { full_name?: string; expires_at?: string };
              const expired = isExpired(meta);
              return (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p><strong>{meta.full_name ?? "Teste"}</strong> · {u.email}</p>
                    <p className={`text-xs ${expired ? "text-brand-red" : "text-muted-foreground"}`}>
                      {expired ? "Expirado" : meta.expires_at ? `Vale até ${fmt(meta.expires_at)}` : "Sem validade definida"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ExtendTestUserForm id={u.id} />
                    {!expired && (
                      <form action={endTestUser}>
                        <input type="hidden" name="id" value={u.id} />
                        <button className="text-xs text-brand-red underline">Encerrar agora</button>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
