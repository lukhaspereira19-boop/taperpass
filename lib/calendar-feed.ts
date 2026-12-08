import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Token secreto do link de agenda (não precisa guardar no banco: é derivado da chave do servidor). */
export function feedToken(shopId: string, barber: string) {
  const key = process.env.CALENDAR_FEED_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return createHmac("sha256", key).update(`agenda:${shopId}:${barber}`).digest("base64url").slice(0, 32);
}

export function validFeedToken(shopId: string, barber: string, token: string) {
  const a = Buffer.from(feedToken(shopId, barber)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Link https do feed e o link que abre o Google Agenda já pedindo para adicionar */
export function feedLinks(origin: string, shopId: string, barber: string) {
  const url = `${origin}/api/agenda/${shopId}?b=${barber}&t=${feedToken(shopId, barber)}`;
  const webcal = url.replace(/^https?:\/\//, "webcal://");
  return { url, google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` };
}
