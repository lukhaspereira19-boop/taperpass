import { Emblem, PoleStripe } from "@/components/brand/logo";

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Emblem size={160} priority />
      <PoleStripe className="max-w-40 rounded-full" />
      <h1 className="font-display text-2xl">Você está offline</h1>
      <p className="text-sm text-muted-foreground">Conecte-se à internet para ver horários e agendar.</p>
    </main>
  );
}
