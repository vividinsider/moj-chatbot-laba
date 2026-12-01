// Ustawienia porannego briefingu. Temat, miasto i waluty zmieniasz tylko tutaj.
export const BRIEFING = {
  miasto: "Warszawa",
  waluty: ["EUR", "USD"],
  tematPrasowki: "sztuczna inteligencja w małych firmach",
  krajSwiat: "PL",
};

export const STREFA = "Europe/Warsaw";

// W bazie czas jest w UTC, na ekranie i w treści pokazujemy polski.
export function czasPolski(value: string | Date) {
  const text = new Intl.DateTimeFormat("pl-PL", { timeZone: STREFA, dateStyle: "short", timeStyle: "short" }).format(
    new Date(value),
  );
  return `${text} (czas polski)`;
}

// Dzisiejsza data w Polsce w zapisie RRRR-MM-DD.
export function dataPolska(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: STREFA, dateStyle: "short" }).format(date);
}
