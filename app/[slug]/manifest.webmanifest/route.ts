// Manifest por tenant: o cliente instala "Barbearia do Zé", abrindo direto em /[slug].
// Sem logo próprio, usa o emblema TaperPass.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const revalidate = 3600;

export async function GET(_: Request, { params }: { params: { slug: string } }) {
  const supabase = createClient();
  const { data: shop } = await supabase
    .from("barbershops")
    .select("name, logo_url")
    .eq("slug", params.slug)
    .eq("is_active", true)
    .maybeSingle();

  if (!shop) return new NextResponse("Not found", { status: 404 });


  return NextResponse.json(
    {
      id: `/${params.slug}`,
      name: shop.name,
      short_name: shop.name.slice(0, 12),
      start_url: `/${params.slug}?source=pwa`,
      scope: `/${params.slug}`,
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#121212",
      icons: shop.logo_url
        ? [{ src: shop.logo_url, sizes: "512x512", type: "image/png", purpose: "any" }]
        : [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
