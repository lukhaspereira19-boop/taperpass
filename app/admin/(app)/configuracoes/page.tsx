import { redirect } from "next/navigation";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { ChangePasswordForm, CreateCollaboratorForm, MyNameForm } from "@/components/admin/settings-forms";
import { Button } from "@/components/ui/button";
import { currentSuperAdmin } from "@/lib/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { removeCollaborator } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const me = await currentSuperAdmin();
  if (!me) redirect("/admin/login");
  const { data: team } = await createAdminClient().from("profiles")
    .select("id, full_name, username, created_at").eq("is_platform_admin", true).order("created_at");

  return (
    <div className="space-y-6">
      <PageTitle>Configurações</PageTitle>

      <Panel title="Minha conta">
        <p className="text-sm text-muted-foreground">Usuário de acesso: <span className="font-medium text-foreground">{me.username ?? "-"}</span></p>
        <MyNameForm name={me.full_name ?? ""} />
      </Panel>

      <Panel title="Trocar senha">
        <ChangePasswordForm />
      </Panel>

      <Panel title="Colaboradores">
        <p className="text-sm text-muted-foreground">
          Colaboradores entram em /admin/login com o usuário e a senha provisória mostrada ao cadastrar, e têm o mesmo acesso que você.
          Depois do primeiro acesso, cada um troca a própria senha aqui em Configurações.
        </p>
        <CreateCollaboratorForm />
        <ul className="divide-y rounded-lg border">
          {(team ?? []).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 p-3 text-sm">
              <div>
                <p className="font-medium">{p.full_name || p.username}{p.id === me.id && <span className="ml-2 text-xs text-muted-foreground">(você)</span>}</p>
                <p className="text-xs text-muted-foreground">@{p.username ?? "-"}</p>
              </div>
              {p.id !== me.id && (
                <form action={removeCollaborator}>
                  <input type="hidden" name="id" value={p.id} />
                  <Button type="submit" size="sm" variant="outline">Remover acesso</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
