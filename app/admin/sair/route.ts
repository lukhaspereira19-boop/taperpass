import { NextResponse, type NextRequest } from "next/server";
import { createAdminSessionClient } from "@/lib/supabase/server";

/** Sai só da sessão do Super Admin (a do app continua). */
export async function POST(request: NextRequest) {
  await createAdminSessionClient().auth.signOut({ scope: "local" });
  return NextResponse.redirect(new URL("/admin/login", request.nextUrl.origin), { status: 303 });
}
