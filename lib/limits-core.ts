// Czysta logika limitów (bez bazy i bez modelu), żeby dało się ją przetestować.
// Plik bez importów: test uruchamia go wprost przez Node.

export const DEFAULT_HOURLY_LIMIT = 50;
export const DEFAULT_DAILY_TOKENS = 10_000;
export const HOUR_MS = 60 * 60 * 1000;
const ZONE = "Europe/Warsaw";

export function readLimit(value: string | undefined, fallback: number) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

// Przesunięcie strefy w minutach dla danej chwili (zima +60, lato +120).
function offsetMinutes(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" }).formatToParts(date);
  const match = (parts.find((part) => part.type === "timeZoneName")?.value ?? "").match(/GMT([+-])(\d{2}):(\d{2})/);
  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

// Północ czasu polskiego dla dnia, w którym jest „now”, jako chwila UTC.
export function warsawDayStart(now: Date) {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: ZONE }).format(now);
  const guess = new Date(`${day}T00:00:00Z`);
  return new Date(guess.getTime() - offsetMinutes(guess) * 60_000);
}

export function nextWarsawDayStart(now: Date) {
  return warsawDayStart(new Date(warsawDayStart(now).getTime() + 26 * HOUR_MS));
}

export type UsageRow = { createdAt: Date; tokens: number };

export type Decision =
  | { ok: true; callsLastHour: number; tokensToday: number }
  | { ok: false; kind: "limit godzinowy" | "limit dzienny"; retryAt: Date; callsLastHour: number; tokensToday: number };

// Decyzja: czy kolejne wywołanie przechodzi. Najpierw limit godzinowy, potem dzienny.
export function decide(rows: UsageRow[], now: Date, hourlyLimit: number, dailyTokens: number): Decision {
  const hourAgo = now.getTime() - HOUR_MS;
  const lastHour = rows.filter((row) => row.createdAt.getTime() > hourAgo);
  const dayStart = warsawDayStart(now).getTime();
  const tokensToday = rows
    .filter((row) => row.createdAt.getTime() >= dayStart)
    .reduce((sum, row) => sum + row.tokens, 0);
  const base = { callsLastHour: lastHour.length, tokensToday };

  if (lastHour.length >= hourlyLimit) {
    // Miejsce zwalnia się, gdy najstarsze z ostatnich wywołań wypadnie z okna godziny.
    const oldest = Math.min(...lastHour.map((row) => row.createdAt.getTime()));
    return { ok: false, kind: "limit godzinowy", retryAt: new Date(oldest + HOUR_MS), ...base };
  }
  if (tokensToday >= dailyTokens) {
    return { ok: false, kind: "limit dzienny", retryAt: nextWarsawDayStart(now), ...base };
  }
  return { ok: true, ...base };
}
