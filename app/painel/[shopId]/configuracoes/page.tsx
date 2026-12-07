import { PageTitle } from "@/components/dashboard/section";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { requireAdmin } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage({ params }: { params: { shopId: string } }) {
  const { shop } = await requireAdmin(params.shopId);
  return (<><PageTitle>Ajustes</PageTitle><SettingsForm shop={shop} /></>);
}
