<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Zasady projektu

- Strony i endpointy dla człowieka najpierw sprawdzają zalogowaną osobę (`lib/auth.ts`) i bez niej zwracają 401 albo przenoszą na /login.
- Rozmowy, wiadomości, profile i wyniki misji czytamy klientem zalogowanej osoby: pilnuje ich RLS.
- Agent niczego nie wysyła na zewnątrz. Wyniki to tekst na ekranie albo wpis w bazie.
- Nie czytamy, nie wypisujemy i nie zapisujemy w kodzie wartości z `.env.local`.

Świadome wyjątki (lekcja 9):

1. Tabela `briefings` (wspólne briefingi i reakcje na webhooki) jest zapisywana i czytana kluczem secret (`lib/supabase.ts`), tak jak baza wiedzy. Strona /briefings czyta ją dopiero po sprawdzeniu zalogowanej osoby.
2. Endpointy dla automatów (`/api/cron/morning`, `/api/webhook`) zamiast zalogowanej osoby sprawdzają sekret z nagłówka `Authorization: Bearer …` (`CRON_SECRET`, `WEBHOOK_SECRET`). Bez sekretu: 401, zanim ruszy baza albo model.
