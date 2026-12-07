import Image from "next/image";
import { cn } from "@/lib/utils";

/** Emblema TaperPass (PNG com fundo transparente). */
export function Emblem({ size = 40, className, priority }: { size?: number; className?: string; priority?: boolean }) {
  return (
    <Image
      src={size > 128 ? "/brand/taperpass-emblem.png" : "/brand/taperpass-emblem-256.png"}
      alt="TaperPass"
      width={size}
      height={size}
      priority={priority}
      className={cn("select-none", className)}
    />
  );
}

/** Letreiro: "TAPERPASS" no estilo do emblema (preto com sombra vermelha). */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn("font-display uppercase tracking-wide text-brand-ink dark:text-white", className)}
      style={{ textShadow: "2px 2px 0 hsl(var(--brand-red))" }}
    >
      TaperPass
    </span>
  );
}

/** Faixa do poste de barbeiro. `animated` para estados de carregamento. */
export function PoleStripe({ className, animated }: { className?: string; animated?: boolean }) {
  return <div aria-hidden className={cn("h-1 w-full bg-barber-pole", animated && "animate-pole", className)} />;
}

export function PoweredBy() {
  return (
    <a href="/" className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
      <Emblem size={20} /> agendamento por <span className="font-condensed font-bold uppercase tracking-wider text-foreground">TaperPass</span>
    </a>
  );
}
