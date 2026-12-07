// npx tsx --test lib/availability/engine.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeSlots } from "./engine";
import { zonedToUtc } from "../tz";

const TZ = "America/Sao_Paulo";
const base = {
  date: "2026-12-14", // segunda
  timezone: TZ,
  workingHours: [
    { weekday: 1, start_time: "09:00:00", end_time: "12:00:00" },
    { weekday: 1, start_time: "13:00:00", end_time: "15:00:00" },
  ],
  busy: [],
  durationMin: 30,
  slotIntervalMin: 15,
  minNoticeMin: 60,
  bookingWindowDays: 30,
  now: new Date("2026-12-10T12:00:00Z"),
};
const local = (s: { startsAt: string }) =>
  new Date(s.startsAt).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

test("converte fuso corretamente (SP = UTC-3)", () => {
  assert.equal(zonedToUtc("2026-12-14", "09:00", TZ).toISOString(), "2026-12-14T12:00:00.000Z");
});

test("grade com pausa: serviço precisa caber no turno", () => {
  const s = computeSlots(base).map(local);
  assert.equal(s[0], "09:00");
  assert.ok(s.includes("11:30"));
  assert.ok(!s.includes("11:45"));   // terminaria 12:15
  assert.ok(!s.includes("12:30"));   // almoço
  assert.equal(s.at(-1), "14:30");
  assert.equal(s.length, 11 + 7);
});

test("remove sobreposição com busy (agendamento/bloqueio)", () => {
  const s = computeSlots({
    ...base,
    busy: [{ starts_at: "2026-12-14T13:00:00Z", ends_at: "2026-12-14T13:30:00Z" }], // 10:00-10:30 local
  }).map(local);
  for (const t of ["09:45", "10:00", "10:15"]) assert.ok(!s.includes(t), t);
  assert.ok(s.includes("09:30") && s.includes("10:30"));
});

test("antecedência mínima e janela", () => {
  const now = zonedToUtc("2026-12-14", "10:20", TZ);
  const s = computeSlots({ ...base, now }).map(local);
  assert.equal(s[0], "11:30");       // 10:20 + 60min -> primeiro slot alinhado >= 11:20
  assert.deepEqual(computeSlots({ ...base, date: "2027-02-01" }), []);
  assert.deepEqual(computeSlots({ ...base, date: "2026-12-13" }), []); // domingo sem grade
});
