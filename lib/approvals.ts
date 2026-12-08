import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

export const BAN_FOREVER = "876000h";

/** Contas criadas por e-mail e senha aguardando aprovação do Super Admin */
export async function pendingSignups() {
  const { data } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 });
  return (data?.users ?? [])
    .filter((u) => u.app_metadata?.approval === "pending")
    .map((u) => ({ id: u.id, email: u.email ?? "", name: (u.user_metadata?.full_name as string | undefined) ?? "", created_at: u.created_at }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function approvalOf(email: string) {
  const { data } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 });
  return data?.users.find((u) => u.email?.toLowerCase() === email)?.app_metadata?.approval as string | undefined;
}
