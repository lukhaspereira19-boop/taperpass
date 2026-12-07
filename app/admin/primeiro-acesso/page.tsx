import { Emblem, PoleStripe } from "@/components/brand/logo";
import { FirstAccessForm } from "@/components/admin/first-access-form";

export default function FirstAccessPage() {
  return (
    <main className="flex min-h-dvh flex-col bg-brand-ink text-white">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-6">
        <Emblem size={110} priority className="rounded-full bg-white" />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.3em] text-white/70">Primeiro acesso</p>
        <div className="w-full rounded-xl bg-background p-5 text-foreground"><FirstAccessForm /></div>
      </div>
    </main>
  );
}
