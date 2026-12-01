// Tabela briefings: wspólne wpisy agenta, bez właściciela. Cron i webhook nie mają
// zalogowanej osoby, więc zapis i odczyt idą kluczem secret, wyłącznie na serwerze.
import { getSupabase } from "@/lib/supabase";

export type Trigger = "ręcznie" | "cron" | "webhook";
export type BriefingStatus = "ok" | "częściowy" | "błąd" | "w toku";

export type BriefingRow = {
  id: number;
  created_at: string;
  content: string;
  status: BriefingStatus;
  trigger_type: Trigger;
  sources: unknown;
  attempts: number;
};

type Result = { content: string; status: BriefingStatus; sources: unknown };

// Wpis „w toku” starszy niż 2 minuty to przerwana próba: wolno ją powtórzyć.
const STALE_MS = 2 * 60 * 1000;
const UNIQUE_VIOLATION = "23505";

function dbError(action: string, message: string) {
  return new Error(`Błąd bazy (${action}): ${message}`);
}

export async function insertBriefing(trigger: Trigger, result: Result) {
  const { data, error } = await getSupabase()
    .from("briefings")
    .insert({ ...result, trigger_type: trigger })
    .select("id, created_at")
    .single();
  if (error || !data) throw dbError("zapis briefingu", error?.message ?? "brak danych");
  return { id: data.id as number, createdAt: data.created_at as string };
}

export type Claim =
  | { kind: "claimed"; id: number; attempts: number; createdAt: string }
  | { kind: "done"; id: number }
  | { kind: "running"; id: number };

// Rezerwuje zdarzenie, zanim uruchomimy model. Unikalny indeks na event_id sprawia,
// że z dwóch równoczesnych wywołań wygrywa jedno. Nieudaną próbę można ponowić.
export async function claimEvent(eventKey: string, trigger: Trigger, sources: unknown): Promise<Claim> {
  const db = getSupabase();
  const inserted = await db
    .from("briefings")
    .insert({ content: "Agent pracuje…", status: "w toku", trigger_type: trigger, sources, event_id: eventKey })
    .select("id, created_at")
    .single();
  if (!inserted.error && inserted.data) {
    return { kind: "claimed", id: inserted.data.id, attempts: 1, createdAt: inserted.data.created_at };
  }
  if (inserted.error?.code !== UNIQUE_VIOLATION) {
    throw dbError("rezerwacja zdarzenia", inserted.error?.message ?? "brak danych");
  }

  const existing = await db
    .from("briefings")
    .select("id, status, attempts, updated_at")
    .eq("event_id", eventKey)
    .single();
  if (existing.error || !existing.data) throw dbError("odczyt zdarzenia", existing.error?.message ?? "brak danych");
  const row = existing.data;

  const stale = row.status === "w toku" && Date.now() - new Date(row.updated_at).getTime() > STALE_MS;
  if (row.status !== "błąd" && !stale) {
    return row.status === "w toku" ? { kind: "running", id: row.id } : { kind: "done", id: row.id };
  }

  // Warunek na attempts: tylko jedno z równoczesnych ponowień przejmie wpis.
  // Nowa próba dostaje nową datę, żeby historia pokazywała czas wykonania.
  const now = new Date().toISOString();
  const retried = await db
    .from("briefings")
    .update({ status: "w toku", attempts: row.attempts + 1, created_at: now, updated_at: now, trigger_type: trigger, sources })
    .eq("id", row.id)
    .eq("attempts", row.attempts)
    .select("id");
  if (retried.error) throw dbError("ponowienie zdarzenia", retried.error.message);
  return retried.data?.length
    ? { kind: "claimed", id: row.id, attempts: row.attempts + 1, createdAt: now }
    : { kind: "running", id: row.id };
}

// Zapisuje wynik tylko tej próby, która zarezerwowała wpis. Gdy w międzyczasie
// przejęła go nowsza próba, jej wyniku nie wolno nadpisać.
export async function finishEvent(claim: { id: number; attempts: number }, result: Result) {
  const { data, error } = await getSupabase()
    .from("briefings")
    .update({ ...result, updated_at: new Date().toISOString() })
    .eq("id", claim.id)
    .eq("attempts", claim.attempts)
    .select("id");
  if (error) throw dbError("zapis wyniku", error.message);
  if (!data?.length) throw new Error("Wpis przejęła nowsza próba.");
}

export async function listBriefings(): Promise<BriefingRow[]> {
  const { data, error } = await getSupabase()
    .from("briefings")
    .select("id, created_at, content, status, trigger_type, sources, attempts")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw dbError("odczyt briefingów", error.message);
  return (data ?? []) as BriefingRow[];
}
