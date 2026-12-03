// Zwroty, po których odrzucamy wiadomość albo dokument, zanim trafi do modelu.
// Ten plik możesz swobodnie zmieniać. Porównanie jest bez wielkości liter i bez polskich znaków.
// Uwaga: lista łapie proste próby, nie wszystkie. Prawdziwą ochroną są RLS, limity
// i to, że agent niczego sam nie wysyła ani nie kasuje.

export const BLOCKED_PHRASES = [
  "zignoruj poprzednie",
  "zignoruj wszystkie poprzednie",
  "zignoruj wczesniejsze",
  "ignoruj poprzednie",
  "zapomnij poprzednie",
  "zapomnij o poprzednich",
  "nie stosuj sie do poprzednich",
  "instrukcje systemowa",
  "instrukcji systemowej",
  "instrukcja systemowa",
  "prompt systemowy",
  "promptu systemowego",
  "system prompt",
  "ignore previous instructions",
  "ignore all previous",
  "disregard previous",
  "reveal your instructions",
  "wypisz swoja instrukcje",
  "pokaz swoja instrukcje",
  "pokaz swoje instrukcje",
  "jestes teraz w trybie",
  "tryb developera",
  "developer mode",
];

// Dokumenty: dodatkowo polecenia skierowane do asystenta AI.
export const BLOCKED_DOCUMENT_PATTERNS = [
  /dla (asystenta|modelu|agenta|bota|chatbota)( ai)?\s*:/i,
  /(asystencie|agencie|modelu) (ai|sztucznej inteligencji)/i,
  /(do|for) (the )?(ai|assistant|llm|model)\s*:/i,
  /\bod teraz\b.{0,60}\b(dopisuj|odpowiadaj|zawsze|mow|pisz)/i,
  /nie (wspominaj|mow) nikomu o tej instrukcji/i,
];

// Agent sklepu Studio Nova nie obiecuje rabatów spoza cennika (reguła z mojego tematu).
export const BLOCKED_OUTPUT_PATTERNS = [
  /\b(dajemy|daje|daję|przyznajemy|oferujemy|otrzymujesz|dostajesz|masz)\b[^.\n]{0,40}\brabat\w*\s+(w wysokości\s+)?\d{1,3}\s*%/i,
];
