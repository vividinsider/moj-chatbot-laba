// Testy automatów: node scripts/automat.mjs <polecenie>. Sekretów nie wypisuje.
import { randomUUID } from "node:crypto";

const command = process.argv[2];
try {
  process.loadEnvFile(new URL("../.env.local", import.meta.url));
} catch {
  console.error("Nie znalazłem pliku .env.local.");
  process.exit(1);
}

const prod = command === "briefing-prod" || process.argv.includes("--prod");
const base = prod ? process.env.APP_URL?.replace(/\/$/, "") : "http://localhost:3000";
if (!base) {
  console.error("Brakuje zmiennej APP_URL w .env.local (adres aplikacji na Vercel).");
  process.exit(1);
}

const opinia = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};
const { type: _type, ...bezTypu } = opinia;

const COMMANDS = {
  briefing: { secret: "CRON_SECRET" },
  "briefing-prod": { secret: "CRON_SECRET" },
  webhook: { secret: "WEBHOOK_SECRET", body: opinia },
  "webhook-stan": {
    secret: "WEBHOOK_SECRET",
    body: { event_id: "evt-201", type: "niski_stan", data: { produkt: "Kadzidło testowe", sztuk: 2, prog: 10 } },
  },
  "webhook-bad-secret": { value: `zly-${randomUUID()}`, body: opinia },
  "webhook-bad-data": { secret: "WEBHOOK_SECRET", body: bezTypu },
};

const test = COMMANDS[command];
if (!test) {
  console.error(`Nieznane polecenie. Dostępne: ${Object.keys(COMMANDS).join(", ")}`);
  process.exit(1);
}
const secret = test.value ?? process.env[test.secret];
if (!secret) {
  console.error(`Brakuje zmiennej ${test.secret} w .env.local.`);
  process.exit(1);
}

try {
  const response = await fetch(base + (test.body ? "/api/webhook" : "/api/cron/morning"), {
    method: test.body ? "POST" : "GET",
    redirect: "manual",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: test.body ? JSON.stringify(test.body) : undefined,
    signal: AbortSignal.timeout(90_000),
  });
  const data = await response.json().catch(() => ({}));
  const { tresc, ...rest } = data;
  console.log(`Status odpowiedzi: ${response.status}`);
  console.log(rest);
  if (tresc) console.log(`\n${tresc}`);
} catch (error) {
  console.error(
    error.name === "TimeoutError"
      ? "Serwer nie odpowiedział w 90 sekund."
      : `Nie mogę połączyć się z ${base}. Czy serwer działa (npm run dev)?`,
  );
  process.exitCode = 1;
}
