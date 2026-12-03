// Test progów bez bazy i bez modelu: node scripts/test-limity.ts
import assert from "node:assert/strict";
import { decide, nextWarsawDayStart, warsawDayStart, type UsageRow } from "../lib/limits-core.ts";

const HOUR = 60 * 60 * 1000;
const now = new Date("2026-12-03T17:30:00Z"); // 18:30 czasu polskiego
const calls = (count: number, minutesAgo: number, tokens = 10): UsageRow[] =>
  Array.from({ length: count }, (_, index) => ({
    createdAt: new Date(now.getTime() - (minutesAgo - index * 0.1) * 60_000),
    tokens,
  }));
let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✔ ${name}`);
}

check("49 wywołań w godzinie: 50. przechodzi", () => {
  assert.equal(decide(calls(49, 30), now, 50, 10_000).ok, true);
});
check("50 wywołań w godzinie: 51. jest odrzucane (limit godzinowy)", () => {
  const result = decide(calls(50, 30), now, 50, 10_000);
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.kind, "limit godzinowy");
});
check("po godzinie stare wywołania wypadają z okna i znów można pisać", () => {
  const later = new Date(now.getTime() + HOUR);
  assert.equal(decide(calls(50, 30), later, 50, 10_000).ok, true);
});
check("10 000 tokenów dziś: kolejne wywołanie odrzucone (limit dzienny)", () => {
  const result = decide([{ createdAt: new Date(now.getTime() - 3 * HOUR), tokens: 10_000 }], now, 50, 10_000);
  assert.equal(!result.ok && result.kind, "limit dzienny");
});
check("9 999 tokenów dziś: wywołanie przechodzi", () => {
  assert.equal(decide([{ createdAt: new Date(now.getTime() - 3 * HOUR), tokens: 9_999 }], now, 50, 10_000).ok, true);
});
check("zużycie z wczoraj nie liczy się do dzisiejszego limitu", () => {
  const yesterday = new Date("2026-12-02T22:30:00Z"); // 23:30 czasu polskiego, 2.12
  assert.equal(decide([{ createdAt: yesterday, tokens: 50_000 }], now, 50, 10_000).ok, true);
});
check("dzień zaczyna się o północy czasu polskiego (zimą 23:00 UTC)", () => {
  assert.equal(warsawDayStart(now).toISOString(), "2026-12-02T23:00:00.000Z");
  assert.equal(nextWarsawDayStart(now).toISOString(), "2026-12-03T23:00:00.000Z");
});
check("latem północ to 22:00 UTC", () => {
  assert.equal(warsawDayStart(new Date("2026-07-10T12:00:00Z")).toISOString(), "2026-07-09T22:00:00.000Z");
});
check("każde konto ma osobny licznik (decyzja liczy tylko wiersze jednej osoby)", () => {
  const kontoA = calls(50, 30);
  const kontoB: UsageRow[] = [];
  assert.equal(decide(kontoA, now, 50, 10_000).ok, false);
  assert.equal(decide(kontoB, now, 50, 10_000).ok, true);
});

console.log(`\nWszystkie testy przeszły: ${passed}/${passed}.`);
