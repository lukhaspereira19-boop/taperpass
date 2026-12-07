import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type PublicShop = {
  id: string; slug: string; name: string; description: string | null;
  logo_url: string | null; cover_url: string | null; phone: string | null; address: string | null;
  timezone: string; booking_window_days: number;
  require_deposit: boolean; deposit_type: "percent" | "fixed"; deposit_value: number;
  allow_pay_on_site: boolean; subscriptions_unlocked_at: string | null;
  online_payments_enabled: boolean;
};

// cache() dedup por request (layout + page)
export const getShopBySlug = cache(async (slug: string): Promise<PublicShop | null> => {
  const { data } = await createClient()
    .from("barbershops")
    .select("id, slug, name, description, logo_url, cover_url, phone, address, timezone, booking_window_days, require_deposit, deposit_type, deposit_value, allow_pay_on_site, subscriptions_unlocked_at, online_payments_enabled")
    .eq("slug", slug.toLowerCase())
    .eq("is_active", true)
    .maybeSingle();
  return data as PublicShop | null;
});

export const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
