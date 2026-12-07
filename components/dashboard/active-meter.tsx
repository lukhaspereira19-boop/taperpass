import { cn } from "@/lib/utils";

/** Medidor até o desbloqueio do clube: barra em forma de poste de barbeiro. */
export function ActiveMeter({ active, threshold, unlocked, expiring = 0, windowDays, size = "md" }: {
  active: number; threshold: number; unlocked: boolean; expiring?: number; windowDays: number; size?: "md" | "lg";
}) {
  const pct = Math.min(100, Math.round((active / threshold) * 100));
  const missing = Math.max(threshold - active, 0);

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Clientes ativos ({windowDays} dias)</p>
          <p className={cn("font-bold leading-none", size === "lg" ? "text-6xl" : "text-4xl")}>
            {active}<span className="text-lg text-muted-foreground">/{threshold}</span>
          </p>
        </div>
        {unlocked
          ? <span className="rounded-full bg-brand-blue px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">Clube liberado</span>
          : <span className="rounded-full border-2 border-brand-red px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand-red">Faltam {missing}</span>}
      </div>

      {/* "vidro" do poste */}
      <div className={cn("relative overflow-hidden rounded-full border-2 border-brand-ink bg-muted dark:border-white", size === "lg" ? "h-8" : "h-6")}
           role="progressbar" aria-valuenow={active} aria-valuemin={0} aria-valuemax={threshold}>
        <div className={cn("h-full bg-barber-pole", !unlocked && "animate-pole")} style={{ width: `${unlocked ? 100 : pct}%` }} />
        {/* marcas de 10 em 10 */}
        <div className="pointer-events-none absolute inset-0 flex justify-between px-[1px]">
          {Array.from({ length: 9 }, (_, i) => <span key={i} className="my-1 w-px bg-brand-ink/20 first:invisible" />)}
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {unlocked
          ? "Você já pode criar planos de assinatura para seus clientes."
          : `Com ${threshold} clientes ativos o Clube de Assinaturas é liberado automaticamente.`}
        {expiring > 0 && (
          <span className="mt-1 block font-medium text-brand-red">
            {expiring} cliente{expiring > 1 ? "s" : ""} sai{expiring > 1 ? "em" : ""} da contagem nos próximos 7 dias se não voltar{expiring > 1 ? "em" : ""}.
          </span>
        )}
      </p>
    </div>
  );
}

/** Mini gráfico dos snapshots diários */
export function Sparkline({ data, threshold }: { data: { date: string; value: number }[]; threshold: number }) {
  if (data.length < 2) return <p className="text-xs text-muted-foreground">O histórico aparece após alguns dias de uso.</p>;
  const W = 300, H = 60;
  const max = Math.max(threshold, ...data.map((d) => d.value));
  const x = (i: number) => (i / (data.length - 1)) * W;
  const y = (v: number) => H - (v / max) * H;
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full" aria-label="Evolução de clientes ativos">
      <line x1="0" x2={W} y1={y(threshold)} y2={y(threshold)} stroke="hsl(var(--brand-red))" strokeDasharray="4 4" strokeWidth="1" />
      <path d={path} fill="none" stroke="hsl(var(--brand-blue))" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}
