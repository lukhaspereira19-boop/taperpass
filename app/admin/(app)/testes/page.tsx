import { Panel } from "@/components/dashboard/section";
import { CreateTestUserForm, ResetTestPasswordForm } from "@/components/admin/test-user-forms";
import { createAdminClient } from "@/lib/supabase/admin";
import { TEST_DOMAIN } from "@/lib/test-users";

export default async function TestUsersPage() {
  const { data: users } = await createAdminClient().from("profiles")
    .select("id, full_name, email, created_at").ilike("email", `%@${TEST_DOMAIN}`).order("created_at", { ascending: false });

  return (
    <>
      <h1 className="font-condensed text-xl font-bold uppercase tracking-wider">Usuários de teste</h1>
      <Panel title="Criar usuário de teste">
        <p className="text-sm text-muted-foreground">
          Use para testar como dono de barbearia ou como cliente, sem conta Google. A senha aparece uma vez só.
        </p>
        <CreateTestUserForm />
      </Panel>
      <Panel title="Como entrar com um usuário de teste">
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Abra uma <strong>janela anônima</strong> (ou outro navegador), para não sair do seu Super Admin.</li>
          <li>Acesse <strong>/entrar-teste</strong> no site e entre com o e-mail e a senha do usuário.</li>
          <li>Como dono: você cai no painel e cria a barbearia. Como cliente: abra o link da barbearia e agende.</li>
        </ol>
      </Panel>
      <Panel title={`Usuários criados (${users?.length ?? 0})`}>
        {!users?.length ? <p className="text-sm text-muted-foreground">Nenhum ainda.</p> : (
          <ul className="divide-y text-sm">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><strong>{u.full_name}</strong> · {u.email}</span>
                <ResetTestPasswordForm id={u.id} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
