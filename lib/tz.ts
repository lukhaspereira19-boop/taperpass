// Conversão fuso <-> UTC sem dependências (Intl). Suporta DST.

const dtf = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = dtf.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    dtf.set(tz, f);
  }
  return f;
}

/** offset (ms) do fuso no instante `utcMs`: local - UTC */
function tzOffset(utcMs: number, tz: string) {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2026-12-14" + "09:30[:00]" no fuso `tz` -> Date (UTC) */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm, ss = 0] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  let utc = guess - tzOffset(guess, tz);
  const corrected = guess - tzOffset(utc, tz); // ajuste em transição de DST
  if (corrected !== utc) utc = corrected;
  return new Date(utc);
}

/** Date -> "YYYY-MM-DD" no fuso */
export function toZonedDate(d: Date, tz: string): string {
  const p = Object.fromEntries(fmt(tz).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = domingo (igual ao extract(dow) do Postgres) */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
