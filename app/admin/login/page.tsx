import { Emblem, PoleStripe } from "@/components/brand/logo";
import { AdminLoginForm } from "@/components/admin/login-form";

export default function AdminLoginPage() {
  return (
    <main className="flex min-h-dvh flex-col bg-brand-ink text-white">
      <PoleStripe className="h-2" />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 p-6">
        <Emblem size={140} priority className="rounded-full bg-white" />
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.3em] text-white/70">Super Admin</p>
        <div className="w-full rounded-xl bg-background p-5 text-foreground"><AdminLoginForm /></div>
      </div>
    </main>
  );
}
