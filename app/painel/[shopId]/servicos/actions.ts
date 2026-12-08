"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError, parseBRL } from "@/lib/panel";
import { createPanelClient } from "@/lib/supabase/server";

function read(fd: FormData) {
  const name = String(fd.get("name") ?? "").trim();
  const duration = Number(fd.get("duration_min"));
  const price = parseBRL(fd.get("price"));
  if (!name) return { error: "Informe o nome." } as const;
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) return { error: "Duração entre 5 e 480 min." } as const;
  if (price === null) return { error: "Preço inválido." } as const;
  return { values: { name, duration_min: duration, price_cents: price, description: String(fd.get("description") ?? "") || null } };
}

export async function saveService(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const id = fd.get("id") ? String(fd.get("id")) : null;
  const r = read(fd);
  if ("error" in r) return { error: r.error };

  const supabase = createPanelClient();
  const { error } = id
    ? await supabase.from("services").update({ ...r.values, is_active: fd.get("is_active") === "on" }).eq("id", id).eq("barbershop_id", shopId)
    : await supabase.from("services").insert({ ...r.values, barbershop_id: shopId });
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}/servicos`);
  return { ok: true, message: id ? "Serviço atualizado." : "Serviço criado." };
}
