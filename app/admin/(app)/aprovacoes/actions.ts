"use server";
import { revalidatePath } from "next/cache";
import { currentSuperAdmin } from "@/lib/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";

async function pendingUser(id: string) {
  const { data } = await createAdminClient().auth.admin.getUserById(id);
  return data.user?.app_metadata?.approval === "pending" ? data.user : null;
}

export async function approveSignup(fd: FormData) {
  if (!(await currentSuperAdmin())) return;
  const user = await pendingUser(String(fd.get("id") ?? ""));
  if (!user) return;
  await createAdminClient().auth.admin.updateUserById(user.id, {
    ban_duration: "none", app_metadata: { ...user.app_metadata, approval: "approved" },
  });
  revalidatePath("/admin", "layout");
}

export async function rejectSignup(fd: FormData) {
  if (!(await currentSuperAdmin())) return;
  const user = await pendingUser(String(fd.get("id") ?? ""));
  if (!user) return;
  await createAdminClient().auth.admin.deleteUser(user.id);
  revalidatePath("/admin", "layout");
}
