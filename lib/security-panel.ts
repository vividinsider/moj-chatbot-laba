// Dane panelu bezpieczeństwa. Czytane kluczem secret — wywołuj WYŁĄCZNIE po sprawdzeniu,
// że zalogowana osoba jest administratorem (isAdmin).
import { nextWarsawDayStart, warsawDayStart } from "@/lib/limits-core";
import { getSupabase } from "@/lib/supabase";
import { dailyTokenLimit, hourlyLimit } from "@/lib/usage";

export type SecurityEvent = { id: number; created_at: string; user_email: string | null; kind: string; reason: string };
export type UserUsage = { email: string; calls: number; tokens: number; percent: number };
export type Alert = { email: string; text: string };

export async function loadSecurityPanel() {
  const db = getSupabase();
  const now = new Date();
  const dayStart = warsawDayStart(now);
  const limit = dailyTokenLimit();

  const [events, usage] = await Promise.all([
    db
      .from("security_events")
      .select("id, created_at, user_email, kind, reason")
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("api_usage")
      .select("user_email, input_tokens, output_tokens")
      .gte("created_at", dayStart.toISOString())
      .limit(20000),
  ]);
  if (events.error) throw new Error(`Błąd odczytu zdarzeń: ${events.error.message}`);
  if (usage.error) throw new Error(`Błąd odczytu użycia: ${usage.error.message}`);

  const byUser = new Map<string, UserUsage>();
  for (const row of usage.data ?? []) {
    const email = row.user_email ?? "(bez e-maila)";
    const item = byUser.get(email) ?? { email, calls: 0, tokens: 0, percent: 0 };
    item.calls += 1;
    item.tokens += (row.input_tokens ?? 0) + (row.output_tokens ?? 0);
    item.percent = Math.round((item.tokens / limit) * 100);
    byUser.set(email, item);
  }
  const top = [...byUser.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 10);

  // Alerty: dzisiejsze przekroczenia limitów oraz zużycie co najmniej 80% budżetu dnia.
  const alerts: Alert[] = [];
  const seen = new Set<string>();
  for (const event of events.data ?? []) {
    if (!event.kind.startsWith("limit") || new Date(event.created_at) < dayStart) continue;
    const email = event.user_email ?? "(nieznany)";
    const key = `${email}|${event.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    alerts.push({ email, text: `przekroczony ${event.kind}` });
  }
  for (const user of top) {
    if (user.percent >= 100 && seen.has(`${user.email}|limit dzienny`)) continue;
    if (user.percent >= 80) alerts.push({ email: user.email, text: `zużył ${user.percent}% dziennego limitu tokenów` });
  }

  const reset = nextWarsawDayStart(now);
  return {
    events: (events.data ?? []) as SecurityEvent[],
    top,
    alerts,
    dayStart,
    reset,
    minutesToReset: Math.ceil((reset.getTime() - now.getTime()) / 60_000),
    limits: { hourly: hourlyLimit(), daily: limit },
  };
}
