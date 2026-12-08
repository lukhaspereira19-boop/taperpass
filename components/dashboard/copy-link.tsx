"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" size="sm" variant="outline" className="gap-2"
      onClick={async () => { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2000); }}>
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{done ? "Copiado" : "Copiar link"}
    </Button>
  );
}
