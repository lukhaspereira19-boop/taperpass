import Link from "next/link";
import { Emblem, PoleStripe } from "@/components/brand/logo";

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
        <Emblem size={220} priority />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">
          Agendamento <span className="text-brand-red">★</span> Assinatura
        </p>
        <Link href="/painel" className="w-full rounded-md bg-primary px-4 py-3 font-semibold text-primary-foreground">
          Sou barbearia: abrir o painel
        </Link>
        <Link href="/admin/login" className="text-sm text-muted-foreground underline">
          Acesso administrativo
        </Link>
      </div>
      <PoleStripe className="h-2" />
    </main>
  );
}
