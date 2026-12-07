"use server";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/dashboard/action-form";
import { dbError, parseBRL } from "@/lib/panel";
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
    logo_url: str(fd, "logo_url"),
    cover_url: str(fd, "cover_url"),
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
