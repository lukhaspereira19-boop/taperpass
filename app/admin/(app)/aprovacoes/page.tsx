import { Check, X } from "lucide-react";
import { PageTitle, Panel } from "@/components/dashboard/section";
import { Button } from "@/components/ui/button";
import { pendingSignups } from "@/lib/approvals";
import { approveSignup, rejectSignup } from "./actions";

export const dynamic = "force-dynamic";

export default async function AprovacoesPage() {
  const pending = await pendingSignups();
  const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return (
    <>
      <PageTitle>Aprovações</PageTitle>
      <Panel title={`Contas aguardando aprovação (${pending.length})`}>
        <p className="text-sm text-muted-foreground">
          Quem cria conta com e-mail e senha (sem Google) só consegue entrar depois que você aprovar. Recusar apaga o cadastro.
        </p>
        {pending.length === 0
          ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum pedido no momento.</p>
          : (
            <ul className="divide-y rounded-lg border">
              {pending.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{u.name || "Sem nome"}</p>
                    <p className="text-xs text-muted-foreground">{u.email} · pedido em {when(u.created_at)}</p>
                  </div>
                  <div className="flex gap-2">
                    <form action={approveSignup}><input type="hidden" name="id" value={u.id} />
                      <Button size="sm" className="gap-1"><Check className="h-4 w-4" /> Aprovar</Button></form>
                    <form action={rejectSignup}><input type="hidden" name="id" value={u.id} />
                      <Button size="sm" variant="outline" className="gap-1"><X className="h-4 w-4" /> Recusar</Button></form>
                  </div>
                </li>
              ))}
            </ul>
          )}
      </Panel>
    </>
  );
}
