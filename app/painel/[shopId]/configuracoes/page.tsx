import { PageTitle, Panel } from "@/components/dashboard/section";
import { ImageUpload } from "@/components/dashboard/image-upload";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { requireAdmin } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage({ params }: { params: { shopId: string } }) {
  const { shop } = await requireAdmin(params.shopId);
  return (
    <>
      <PageTitle>Configurações</PageTitle>
      <Panel title="Identidade visual">
        <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
          <ImageUpload shopId={shop.id} kind="logo" current={shop.logo_url} label="Emblema da barbearia"
            hint="Quadrada, PNG ou JPG, até 3 MB. Aparece no menu e na sua página." />
          <ImageUpload shopId={shop.id} kind="cover" current={shop.cover_url} label="Capa da página"
            hint="Horizontal (ex.: 1600 × 600), até 3 MB. Fica no topo da sua página de agendamento." />
        </div>
      </Panel>
      <SettingsForm shop={shop} />
    </>
  );
}
