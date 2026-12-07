import { GoogleSignInButton } from "@/components/auth/google-sign-in";
import { Emblem, PoleStripe } from "@/components/brand/logo";
import { safeNext } from "@/lib/safe-redirect";

export default function LoginPage({ searchParams }: { searchParams: { next?: string; error?: string } }) {
  const next = safeNext(searchParams.next);
  return (
    <main className="flex min-h-dvh flex-col">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-6">
        <Emblem size={220} priority />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">
          Agendamento <span className="text-brand-red">★</span> Assinatura
        </p>
        {searchParams.error && (
          <p className="w-full rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            Não foi possível entrar. Tente novamente.
          </p>
        )}
        <GoogleSignInButton next={next} />
        <p className="text-center text-xs text-muted-foreground">Entre com sua conta Google para agendar e acompanhar seus horários.</p>
      </div>
      <PoleStripe className="h-2" />
    </main>
  );
}
