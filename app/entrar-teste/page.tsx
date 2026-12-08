import { Emblem, PoleStripe } from "@/components/brand/logo";
import { TestLoginForm } from "@/components/admin/test-login-form";
import { safeNext } from "@/lib/safe-redirect";

export const metadata = { robots: { index: false } };

export default function TestLoginPage({ searchParams }: { searchParams: { next?: string } }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-6">
        <Emblem size={140} priority />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">Acesso de teste</p>
        <div className="w-full"><TestLoginForm next={safeNext(searchParams.next, "/painel")} /></div>
      </div>
      <PoleStripe className="h-2" />
    </main>
  );
}
