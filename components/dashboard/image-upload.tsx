"use client";
import { useRef, useState } from "react";
import { ImageUp } from "lucide-react";
import { uploadShopImage } from "@/app/painel/[shopId]/configuracoes/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { cn } from "@/lib/utils";

export function ImageUpload({ shopId, kind, current, label, hint }: {
  shopId: string; kind: "logo" | "cover"; current: string | null; label: string; hint: string;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const src = preview ?? current;
  return (
    <ActionForm action={uploadShopImage} className="space-y-3">
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="kind" value={kind} />
      <p className="text-sm font-medium">{label}</p>
      <button type="button" onClick={() => input.current?.click()}
        className={cn("group relative flex items-center justify-center overflow-hidden border-2 border-dashed bg-muted/50 transition hover:border-brand-blue",
          kind === "logo" ? "h-32 w-32 rounded-full" : "h-32 w-full rounded-xl")}>
        {src
          ? <img src={src} alt="" className="h-full w-full object-cover" />
          : <span className="flex flex-col items-center gap-1 text-xs text-muted-foreground"><ImageUp className="h-6 w-6" aria-hidden />Escolher imagem</span>}
        {src && <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-medium text-white opacity-0 transition group-hover:opacity-100">Trocar</span>}
      </button>
      <input ref={input} type="file" name="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; setPreview(f ? URL.createObjectURL(f) : null); }} />
      <p className="text-xs text-muted-foreground">{hint}</p>
      {preview && <SubmitButton size="sm" pendingText="Enviando...">Salvar imagem</SubmitButton>}
    </ActionForm>
  );
}
