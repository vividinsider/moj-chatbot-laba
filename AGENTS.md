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
3. Notatki agenta są w tabeli `notes` (RLS „tylko własne notatki”) i idą klientem zalogowanej osoby. Nic, co należy do użytkownika, nie jest trzymane w pamięci serwera.
4. Tabele `api_usage` (licznik użycia) i `security_events` (blokady) mają RLS bez polityk: czytamy je i zapisujemy tylko kluczem secret, zawsze po sprawdzeniu logowania (`lib/usage.ts`, `lib/security.ts`). Dzięki temu nikt nie skasuje własnego licznika ani śladu po swojej próbie.

## Bezpieczeństwo (lekcja 10)

- Każde miejsce, w którym użytkownik wywołuje model albo płatną usługę, zaczyna od `guardUsage()` zaraz po logowaniu: 50 wywołań/h (`RATE_LIMIT_PER_HOUR`) i dzienny budżet tokenów (`DAILY_TOKEN_LIMIT`, dzień od północy czasu polskiego). Gdy licznika nie da się odczytać — odmowa. Tokeny zapisuje `trackUsage()` po każdym wywołaniu modelu.
- Walidacja wejścia (`checkMessage`, `checkDocument`) i lista zwrotów w `lib/security-rules.ts`. Dokumenty do bazy wiedzy dodaje tylko administrator (`ADMIN_EMAILS`).
- Filtr wyjścia (`findLeak`): odpowiedź czatu jest zbierana w całości i sprawdzana przed wysłaniem i zapisem; to samo dla analizy, notatek i profilu.
- Panel `/admin/security` tylko dla `ADMIN_EMAILS`, sprawdzane na serwerze przed odczytem danych. W `security_events` nie zapisujemy treści rozmów.
- Atakujemy wyłącznie własną aplikację: `npm run red-team` (konta testowe tworzone i usuwane automatycznie), `npm run test:limity`.
