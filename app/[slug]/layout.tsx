import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Emblem, PoleStripe, PoweredBy } from "@/components/brand/logo";
import { getShopBySlug } from "@/lib/shop";

type Props = { params: { slug: string }; children: React.ReactNode };

export async function generateMetadata({ params }: Omit<Props, "children">): Promise<Metadata> {
  const shop = await getShopBySlug(params.slug);
  if (!shop) return {};
  return {
    title: shop.name,
    description: shop.description ?? `Agende seu horário na ${shop.name}`,
    manifest: `/${shop.slug}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: shop.name, statusBarStyle: "black-translucent" },
    openGraph: { title: shop.name, images: shop.cover_url ? [shop.cover_url] : ["/brand/taperpass-emblem.png"] },
  };
}

export default async function ShopLayout({ params, children }: Props) {
  const shop = await getShopBySlug(params.slug);
  if (!shop) notFound();
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col pb-safe">
      <header className="sticky top-0 z-10 bg-brand-ink text-white">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href={`/${shop.slug}`} className="flex items-center gap-2">
            {shop.logo_url
              ? <img src={shop.logo_url} alt="" className="h-9 w-9 rounded-full bg-white object-cover" />
              : <Emblem size={36} className="rounded-full bg-white" />}
            <span className="font-condensed text-lg font-bold uppercase tracking-wide">{shop.name}</span>
          </Link>
          <Link href={`/${shop.slug}/minha-conta`} className="text-sm text-white/70 hover:text-white">Minha conta</Link>
        </div>
        <PoleStripe />
      </header>
      <div className="flex-1">{children}</div>
      <PoweredBy />
    </div>
  );
}
