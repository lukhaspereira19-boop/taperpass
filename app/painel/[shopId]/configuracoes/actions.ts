"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError, isAdmin, parseBRL, requireMember } from "@/lib/panel";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const int = (fd: FormData, k: string) => Number.parseInt(String(fd.get(k) ?? ""), 10);
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim() || null;

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const depositType = fd.get("deposit_type") === "fixed" ? "fixed" : "percent";
  const depositValue = depositType === "fixed" ? parseBRL(fd.get("deposit_value")) : int(fd, "deposit_value");
  if (depositValue === null || Number.isNaN(depositValue)) return { error: "Valor do sinal inválido." };

  const { error } = await createClient().from("barbershops").update({
    name: str(fd, "name") ?? undefined,
    description: str(fd, "description"),
    phone: str(fd, "phone"),
    address: str(fd, "address"),
    slot_interval_min: int(fd, "slot_interval_min"),
    booking_window_days: int(fd, "booking_window_days"),
    min_notice_min: int(fd, "min_notice_min"),
    cancellation_notice_min: int(fd, "cancellation_notice_min"),
    allow_pay_on_site: fd.get("allow_pay_on_site") === "on",
    require_deposit: fd.get("require_deposit") === "on",
    deposit_type: depositType,
    deposit_value: depositValue,
  }).eq("id", shopId);
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}`, "layout");
  return { ok: true, message: "Ajustes salvos." };
}

const BUCKET = "shop-assets";
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** Envia o emblema (logo) ou a capa da barbearia para o Storage público. */
export async function uploadShopImage(_: ActionState, fd: FormData): Promise<ActionState> {
  const shopId = String(fd.get("shopId"));
  const kind = fd.get("kind") === "cover" ? "cover" : "logo";
  const { supabase, role } = await requireMember(shopId);
  if (!isAdmin(role)) return { error: "Você não tem permissão para isso." };

  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Escolha uma imagem." };
  const ext = TYPES[file.type];
  if (!ext) return { error: "Use uma imagem PNG, JPG ou WEBP." };
  if (file.size > 3 * 1024 * 1024) return { error: "A imagem pode ter no máximo 3 MB." };

  const storage = createAdminClient().storage;
  const { data: bucket } = await storage.getBucket(BUCKET);
  if (!bucket) {
    const { error } = await storage.createBucket(BUCKET, { public: true, fileSizeLimit: 3 * 1024 * 1024, allowedMimeTypes: Object.keys(TYPES) });
    if (error && !error.message.toLowerCase().includes("exist")) return { error: "Não foi possível preparar o armazenamento." };
  }
  const path = `${shopId}/${kind}-${Date.now()}.${ext}`;
  const { error: upErr } = await storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (upErr) return { error: "Não foi possível enviar a imagem." };
  const url = storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

  const { error } = await supabase.from("barbershops").update(kind === "logo" ? { logo_url: url } : { cover_url: url }).eq("id", shopId);
  if (error) return { error: dbError(error) };
  revalidatePath(`/painel/${shopId}`, "layout");
  revalidatePath("/[slug]", "page");
  return { ok: true, message: kind === "logo" ? "Emblema atualizado." : "Capa atualizada." };
}

export async function removeShopImage(fd: FormData) {
  const shopId = String(fd.get("shopId"));
  const kind = fd.get("kind") === "cover" ? "cover" : "logo";
  const { supabase, role } = await requireMember(shopId);
  if (!isAdmin(role)) return;
  await supabase.from("barbershops").update(kind === "logo" ? { logo_url: null } : { cover_url: null }).eq("id", shopId);
  revalidatePath(`/painel/${shopId}`, "layout");
}
