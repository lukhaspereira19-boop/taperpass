import { redirect } from "next/navigation";
import { LoginScreen } from "@/components/auth/login-card";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { data: { user } } = await createClient().auth.getUser();
  if (user) redirect("/painel");
  return <LoginScreen next="/painel" />;
}
