import { cn } from "@/lib/utils";

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h1 className="font-condensed text-xl font-bold uppercase tracking-wider">{children}</h1>
      {action}
    </div>
  );
}

export function Panel({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3 rounded-xl border-2 bg-background p-4", className)}>
      {title && (
        <h2 className="flex items-center gap-2 font-condensed font-bold uppercase tracking-wider">
          <span className="text-brand-red">★</span>{title}
        </h2>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "blue" | "red" }) {
  return (
    <div className="rounded-xl border-2 bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-bold", tone === "blue" && "text-brand-blue dark:text-white", tone === "red" && "text-brand-red")}>{value}</p>
    </div>
  );
}
