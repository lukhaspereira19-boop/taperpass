"use client";
import { useState } from "react";
import { createShop } from "@/app/painel/actions";
import { ActionForm, Check, Field, SubmitButton } from "./action-form";

// keepTrailing: enquanto digita, mantém o "-" do fim (senão não dá pra digitar hífen)
const slugify = (s: string, keepTrailing = false) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(keepTrailing ? /^-+/ : /^-+|-+$/g, "").slice(0, 40);

export function CreateShopForm() {
  const [slug, setSlug] = useState("");
  const [touched, setTouched] = useState(false);
  return (
    <ActionForm action={createShop}>
      <Field label="Nome da barbearia" name="name" required onChange={(e) => !touched && setSlug(slugify(e.target.value))} />
      <Field label="Endereço da página" name="slug" required value={slug}
        onChange={(e) => { setTouched(true); setSlug(slugify(e.target.value, true)); }}
        onBlur={() => setSlug((v) => slugify(v))}
        hint={`Seus clientes vão agendar em taperpass.com.br/${slug || "sua-barbearia"}`} />
      <Check label="Eu também atendo como barbeiro" name="iAmBarber" defaultChecked />
      <SubmitButton className="w-full" pendingText="Criando...">Criar barbearia</SubmitButton>
    </ActionForm>
  );
}
