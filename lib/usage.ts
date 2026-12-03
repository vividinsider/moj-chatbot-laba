// Limity użycia: 50 wywołań na godzinę i dzienny budżet tokenów na osobę.
// Licznikiem jest tabela api_usage (RLS bez polityk), więc czytamy ją kluczem secret,
// zawsze po sprawdzeniu logowania. Cron i webhook nie przechodzą przez te limity.
import { AsyncLocalStorage } from "node:async_hooks";
import type { User } from "@supabase/supabase-js";
import {
  DEFAULT_DAILY_TOKENS,
  DEFAULT_HOURLY_LIMIT,
  HOUR_MS,
  decide,
  readLimit,
  warsawDayStart,
} from "@/lib/limits-core";
import { logSecurityEvent } from "@/lib/security";
import { getSupabase } from "@/lib/supabase";

export function hourlyLimit() {
  return readLimit(process.env.RATE_LIMIT_PER_HOUR, DEFAULT_HOURLY_LIMIT);
}

export function dailyTokenLimit() {
  return readLimit(process.env.DAILY_TOKEN_LIMIT, DEFAULT_DAILY_TOKENS);
}

type Usage = { inputTokens?: number | undefined; outputTokens?: number | undefined } | undefined;

// Licznik tokenów jednego wywołania. Kod biblioteki dopisuje do niego zużycie przez trackUsage().
class Meter {
  inputTokens = 0;
  outputTokens = 0;
  models = new Set<string>();
  constructor(readonly id: number) {}
}

const store = new AsyncLocalStorage<Meter>();

// Wywołuj po każdym wywołaniu modelu. Poza wywołaniem użytkownika (cron, webhook) nic nie robi.
export function trackUsage(usage: Usage, model?: string) {
  const meter = store.getStore();
  if (!meter) return;
  meter.inputTokens += usage?.inputTokens ?? 0;
  meter.outputTokens += usage?.outputTokens ?? 0;
  if (model) meter.models.add(model);
}

function minutesUntil(date: Date) {
  return Math.max(1, Math.ceil((date.getTime() - Date.now()) / 60_000));
}

function refusal(status: number, error: string) {
  return Response.json({ error }, { status });
}

type Guarded = { ok: true; run: <T>(fn: () => Promise<T>) => Promise<T> } | { ok: false; response: Response };

// Jedna funkcja dla wszystkich miejsc, które wywołują model albo płatną usługę.
// Wywołuj zaraz po sprawdzeniu logowania, przed walidacją. Gdy licznika nie da się
// odczytać, odmawiamy: lepiej nie odpowiedzieć niż płacić bez limitu.
export async function guardUsage(user: Pick<User, "id" | "email">, endpoint: string): Promise<Guarded> {
  const db = getSupabase();
  const now = new Date();
  const since = new Date(Math.min(now.getTime() - HOUR_MS, warsawDayStart(now).getTime())).toISOString();

  const { data, error } = await db
    .from("api_usage")
    .select("created_at, input_tokens, output_tokens")
    .eq("user_id", user.id)
    .gte("created_at", since)
    .limit(5000);
  if (error || !data) {
    console.error("Licznik użycia niedostępny:", error?.message);
    return { ok: false, response: refusal(503, "Licznik użycia jest chwilowo niedostępny. Spróbuj za chwilę.") };
  }

  const decision = decide(
    data.map((row) => ({
      createdAt: new Date(row.created_at),
      tokens: (row.input_tokens ?? 0) + (row.output_tokens ?? 0),
    })),
    now,
    hourlyLimit(),
    dailyTokenLimit(),
  );

  if (!decision.ok) {
    const godzina = decision.kind === "limit godzinowy";
    await logSecurityEvent(
      user,
      decision.kind,
      godzina
        ? `${decision.callsLastHour}/${hourlyLimit()} wywołań w ostatniej godzinie (${endpoint})`
        : `${decision.tokensToday}/${dailyTokenLimit()} tokenów dzisiaj (${endpoint})`,
    );
    const when = decision.retryAt.toLocaleTimeString("pl-PL", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit" });
    return {
      ok: false,
      response: refusal(
        429,
        godzina
          ? `Limit ${hourlyLimit()} wiadomości na godzinę wyczerpany. Spróbuj ponownie za ${minutesUntil(decision.retryAt)} min.`
          : `Dzienny limit tokenów się skończył. Odnowi się o ${when} (czas polski).`,
      ),
    };
  }

  const inserted = await db
    .from("api_usage")
    .insert({ user_id: user.id, user_email: user.email ?? null, endpoint })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    console.error("Nie udało się zapisać użycia:", inserted.error?.message);
    return { ok: false, response: refusal(503, "Licznik użycia jest chwilowo niedostępny. Spróbuj za chwilę.") };
  }

  const meter = new Meter(inserted.data.id as number);
  return {
    ok: true,
    // Wszystko, co wykona się w run(), dopisuje tokeny do wiersza tego wywołania.
    run: async (fn) => {
      try {
        return await store.run(meter, fn);
      } finally {
        await saveMeter(meter);
      }
    },
  };
}

async function saveMeter(meter: Meter) {
  if (!meter.inputTokens && !meter.outputTokens && !meter.models.size) return;
  const { error } = await getSupabase()
    .from("api_usage")
    .update({
      model: [...meter.models].join(", ").slice(0, 200) || null,
      input_tokens: meter.inputTokens,
      output_tokens: meter.outputTokens,
    })
    .eq("id", meter.id);
  if (error) console.error("Nie udało się zapisać tokenów:", error.message);
}

