import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function MonthPicker({ base, prev, next, label, isCurrent }: { base: string; prev: string; next: string; label: string; isCurrent: boolean }) {
  const btn = "inline-flex h-9 w-9 items-center justify-center rounded-md border-2 bg-background hover:border-brand-blue";
  return (
    <div className="flex items-center gap-2">
      <Link href={`${base}?mes=${prev}`} className={btn} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></Link>
      <span className="min-w-36 text-center text-sm font-semibold capitalize">{label}</span>
      {isCurrent
        ? <span className={`${btn} opacity-30`} aria-hidden><ChevronRight className="h-4 w-4" /></span>
        : <Link href={`${base}?mes=${next}`} className={btn} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></Link>}
    </div>
  );
}
