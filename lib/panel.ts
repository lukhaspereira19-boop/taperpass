import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createAdminSessionClient, createClient } from "@/lib/supabase/server";

export type Role = "owner" | "manager" | "barber";
export type PanelShop = {
  id: string; slug: string; name: string; description: string | null; phone: string | null; address: string | null;
  logo_url: string | null; cover_url: string | null; timezone: string;
  slot_interval_min: number; booking_window_days: number; min_notice_min: number; cancellation_notice_min: number;
  require_deposit: boolean; deposit_type: "percent" | "fixed"; deposit_value: number; allow_pay_on_site: boolean;
  subscriptions_unlocked_at: string | null; is_active: boolean; online_payments_enabled: boolean; trial_ends_at: string;
};

export const isAdmin = (r: Role) => r === "owner" || r === "manager";

/** Garante login + vínculo com a barbearia. Dedup por request. */
export const requireMember = cache(async (shopId: string) => {
  const appClient = createClient(); // sessão do app (cai para a do Super Admin abaixo)
  const { data: { user: appUser } } = await appClient.auth.getUser();

  let supabase = appClient;
  let user = appUser;
  let data: { role: string; barbershops: unknown } | null = null;
  if (appUser) {
    ({ data } = await appClient.from("barbershop_members").select("role, barbershops(*)")
      .eq("barbershop_id", shopId).eq("user_id", appUser.id).maybeSingle());
  }

  let role: Role;
  let shop: PanelShop;
  if (data) {
    role = data.role as Role;
    shop = data.barbershops as unknown as PanelShop;
  } else {
    // Super Admin (sessão do app ou sessão separada do /admin): acessa qualquer barbearia com poderes de dono
    let adminOk = false;
    if (appUser) {
      const { data: me } = await appClient.from("profiles").select("is_platform_admin").eq("id", appUser.id).maybeSingle();
      adminOk = !!me?.is_platform_admin;
    }
    if (!adminOk) {
      const adminClient = createAdminSessionClient();
      const { data: { user: adminUser } } = await adminClient.auth.getUser();
      if (adminUser) {
        const { data: me } = await adminClient.from("profiles").select("is_platform_admin").eq("id", adminUser.id).maybeSingle();
        if (me?.is_platform_admin) { adminOk = true; supabase = adminClient; user = adminUser; }
      }
    }
    if (!user) redirect(`/login?next=/painel/${shopId}`);
    if (!adminOk) notFound();
    const { data: s } = await supabase.from("barbershops").select("*").eq("id", shopId).maybeSingle();
    if (!s) notFound();
    role = "owner";
    shop = s as unknown as PanelShop;
  }
  const u = user!;
  // barbeiro logado: id do registro em barbers (filtra agenda/horários)
  const { data: me } = await supabase.from("barbers").select("id")
    .eq("barbershop_id", shopId).eq("user_id", u.id).maybeSingle();

  return { supabase, user: u, role, shop, myBarberId: (me?.id as string | undefined) ?? null };
});

export async function requireAdmin(shopId: string) {
  const ctx = await requireMember(shopId);
  if (!isAdmin(ctx.role)) redirect(`/painel/${shopId}`);
  return ctx;
}

export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "40", "40,5", "R$ 1.234,56" -> centavos */
export function parseBRL(v: FormDataEntryValue | null): number | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

export const DB_ERRORS: Record<string, string> = {
  forbidden: "Você não tem permissão para isso.",
  USER_NOT_FOUND: "Esse e-mail ainda não entrou no TaperPass. Peça para a pessoa fazer login uma vez.",
  SUBSCRIPTIONS_LOCKED: "O clube ainda está bloqueado: faltam clientes ativos.",
  INVALID_TRANSITION: "Esse agendamento não pode mudar para esse status.",
  exclusion: "Horários sobrepostos no mesmo dia.",
  duplicate: "Já existe um registro com esse valor (ex.: endereço da página em uso).",
  check: "Valor inválido.",
  ONLINE_PAYMENTS_DISABLED: "Ative os recebimentos online primeiro.",
};
export function dbError(e: { message?: string; code?: string } | null): string {
  if (!e) return "Erro inesperado.";
  if (e.code === "23P01") return DB_ERRORS.exclusion;
  if (e.code === "23505") return DB_ERRORS.duplicate;
  if (e.code === "23514") return DB_ERRORS.check;
  const k = Object.keys(DB_ERRORS).find((k) => e.message?.includes(k));
  return k ? DB_ERRORS[k] : "Não foi possível salvar.";
}
