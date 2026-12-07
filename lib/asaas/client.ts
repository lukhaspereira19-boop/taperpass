import "server-only";

// Sandbox: https://api-sandbox.asaas.com/v3 · Produção: https://api.asaas.com/v3
const BASE = process.env.ASAAS_API_URL ?? "https://api-sandbox.asaas.com/v3";

export class AsaasError extends Error {
  constructor(public status: number, public errors: { code?: string; description?: string }[]) {
    super(errors.map((e) => e.description).filter(Boolean).join("; ") || `Asaas HTTP ${status}`);
  }
}

export async function asaas<T>(
  path: string,
  { method = "GET", body, apiKey }: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; apiKey?: string } = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      access_token: apiKey ?? process.env.ASAAS_API_KEY!,
      "User-Agent": "TaperPass/1.0",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new AsaasError(res.status, json.errors ?? []);
  return json as T;
}
