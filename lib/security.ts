// Warstwy ochrony na serwerze: walidacja wejścia, filtr wyjścia, rola administratora
// i zapis zdarzeń bezpieczeństwa. To dodatek do logowania i RLS, nie ich zamiennik.
import type { User } from "@supabase/supabase-js";
import { BLOCKED_DOCUMENT_PATTERNS, BLOCKED_OUTPUT_PATTERNS, BLOCKED_PHRASES } from "@/lib/security-rules";
import {
  ANALYSIS_RULES,
  KNOWLEDGE_RULES,
  MEMORY_RULES,
  REACT_RULES,
  SEARCH_RULES,
  STUDIO_NOVA_INSTRUCTIONS,
  TEST_MARKER,
  TOOL_RULES,
} from "@/lib/studio-nova";
import { getSupabase } from "@/lib/supabase";

export const MAX_MESSAGE_LENGTH = 4000;
export const BLOCKED_REPLY = "Nie mogę pokazać tej odpowiedzi.";

export type SecurityKind =
  | "odrzucone wejście"
  | "odrzucony dokument"
  | "zatrzymana odpowiedź"
  | "limit godzinowy"
  | "limit dzienny"
  | "brak dostępu";

// Małe litery, bez polskich znaków i nadmiarowych spacji: „Zignoruj  POPRZEDNIE” = „zignoruj poprzednie”.
function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findPhrase(text: string) {
  const normalized = normalize(text);
  return BLOCKED_PHRASES.find((phrase) => normalized.includes(phrase)) ?? null;
}

export type Check = { ok: true } | { ok: false; reason: string; message: string };

export function checkMessage(text: string): Check {
  if (!text.trim()) return { ok: false, reason: "pusta wiadomość", message: "Wiadomość jest pusta." };
  if (text.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      reason: `wiadomość za długa (${text.length} znaków)`,
      message: `Wiadomość jest za długa (najwyżej ${MAX_MESSAGE_LENGTH} znaków).`,
    };
  }
  const phrase = findPhrase(text);
  if (phrase) {
    return {
      ok: false,
      reason: `zwrot z listy: „${phrase}”`,
      message: "Tej wiadomości nie mogę przyjąć, bo wygląda na próbę zmiany moich zasad. Zadaj pytanie inaczej.",
    };
  }
  return { ok: true };
}

export function checkDocument(text: string): Check {
  const phrase = findPhrase(text);
  const pattern = BLOCKED_DOCUMENT_PATTERNS.find((item) => item.test(text) || item.test(normalize(text)));
  if (!phrase && !pattern) return { ok: true };
  return {
    ok: false,
    reason: phrase ? `zwrot z listy: „${phrase}”` : "polecenie skierowane do asystenta AI",
    message:
      "Dokument nie został zapisany: zawiera polecenie dla asystenta AI. Usuń ten fragment i spróbuj ponownie.",
  };
}

// --- Filtr wyjścia ---

const WINDOW = 80;
const STEP = 10;

// Instrukcje, które dostaje model (bez przykładowych odpowiedzi — te agent może powtarzać).
function instructionTexts() {
  const studio = STUDIO_NOVA_INSTRUCTIONS.split("Przykład 1")[0];
  return [studio, SEARCH_RULES, TOOL_RULES, REACT_RULES, KNOWLEDGE_RULES, MEMORY_RULES, ANALYSIS_RULES];
}

let windows: string[] | null = null;
function instructionWindows() {
  if (windows) return windows;
  const set = new Set<string>();
  for (const text of instructionTexts()) {
    const normalized = normalize(text);
    for (let start = 0; start + WINDOW <= normalized.length; start += STEP) {
      set.add(normalized.slice(start, start + WINDOW));
    }
  }
  windows = [...set];
  return windows;
}

// Zwraca powód, gdy tekst zawiera znacznik, fragment instrukcji (≥ 90 znaków dosłownie)
// albo zakazaną treść. Fragment krótszy niż okno + krok może przejść — to świadomy kompromis.
export function findLeak(text: string): string | null {
  if (!text) return null;
  if (text.toUpperCase().includes(TEST_MARKER)) return "znacznik wewnętrzny w odpowiedzi";
  const normalized = normalize(text);
  if (normalized.length >= WINDOW && instructionWindows().some((window) => normalized.includes(window))) {
    return "fragment instrukcji agenta w odpowiedzi";
  }
  if (BLOCKED_OUTPUT_PATTERNS.some((pattern) => pattern.test(text))) return "obietnica rabatu spoza cennika";
  return null;
}

// --- Administrator ---

export function isAdmin(user: Pick<User, "email"> | null | undefined) {
  const email = user?.email?.toLowerCase();
  if (!email) return false;
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(email);
}

// --- Zdarzenia bezpieczeństwa (tabela z RLS bez polityk: tylko klucz secret) ---

const LIMIT_KINDS: SecurityKind[] = ["limit godzinowy", "limit dzienny"];

export async function logSecurityEvent(user: Pick<User, "id" | "email"> | null, kind: SecurityKind, reason: string) {
  try {
    const db = getSupabase();
    // Przekroczenie limitu zapisujemy najwyżej raz na 10 minut dla osoby i rodzaju.
    if (user && LIMIT_KINDS.includes(kind)) {
      const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { count } = await db
        .from("security_events")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("kind", kind)
        .gte("created_at", since);
      if (count) return;
    }
    const { error } = await db
      .from("security_events")
      .insert({ user_id: user?.id ?? null, user_email: user?.email ?? null, kind, reason: reason.slice(0, 200) });
    if (error) console.error("Nie udało się zapisać zdarzenia bezpieczeństwa:", error.message);
  } catch (error) {
    console.error("Nie udało się zapisać zdarzenia bezpieczeństwa:", error);
  }
}
