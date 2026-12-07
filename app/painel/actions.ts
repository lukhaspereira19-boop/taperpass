"use server";
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError } from "@/lib/panel";
import { createClient } from "@/lib/supabase/server";

export async function createShop(_: ActionState, fd: FormData): Promise<ActionState> {
  const name = String(fd.get("name") ?? "").trim();
  const slug = String(fd.get("slug") ?? "").trim().toLowerCase().replace(/^-+|-+$/g, "");
  if (name.length < 2) return { error: "Informe o nome da barbearia." };
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) {
    return { error: "Endereço inválido: use 3 a 40 letras minúsculas, números ou hífen." };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Faça login novamente." };

  const { data: shop, error } = await supabase.from("barbershops").insert({ name, slug }).select("id").single();
  if (error || !shop) return { error: dbError(error) };

  if (fd.get("iAmBarber") === "on") {
    const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", user.id).single();
    await supabase.from("barbers").insert({
      barbershop_id: shop.id, user_id: user.id, display_name: profile?.full_name?.split(" ")[0] ?? "Eu",
    });
  }
  redirect(`/painel/${shop.id}/barbeiros?novo=1`);
}
