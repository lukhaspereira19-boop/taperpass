import { EmailAuth, OrDivider } from "@/components/auth/email-auth";
import { GoogleSignInButton } from "@/components/auth/google-sign-in";
import { Emblem, PoleStripe } from "@/components/brand/logo";

/** Tela de entrada: e-mail e senha + Google. */
export function LoginScreen({ next, error }: { next: string; error?: string }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 p-6">
        <Emblem size={180} priority />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">
          Gestão <span className="text-brand-red">★</span> Assinaturas
        </p>
        {error && (
          <p className="w-full rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            Não foi possível entrar. Tente novamente.
          </p>
        )}
        <EmailAuth next={next} />
        <OrDivider />
        <GoogleSignInButton next={next} variant="outline" />
      </div>
      <PoleStripe className="h-2" />
    </main>
  );
}
