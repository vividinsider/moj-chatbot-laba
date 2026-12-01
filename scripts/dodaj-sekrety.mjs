// Dopisuje do .env.local brakujące zmienne lekcji 9. Istniejących nie zmienia, wartości nie wypisuje.
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2] ?? new URL("../.env.local", import.meta.url);
let text = readFileSync(file, "utf8");
const values = {
  CRON_SECRET: randomBytes(24).toString("hex"),
  WEBHOOK_SECRET: randomBytes(24).toString("hex"),
  OPENROUTER_BRIEFING_MODEL: "google/gemini-3.5-flash-lite",
  APP_URL: "https://moj-chatbot-laba-jet.vercel.app",
};
for (const [name, value] of Object.entries(values)) {
  if (new RegExp(`^${name}=\\S`, "m").test(text)) {
    console.log(`${name}: już jest`);
    continue;
  }
  // Pusta linia „NAZWA=” zostaje zastąpiona, żeby nie było duplikatu.
  text = text.replace(new RegExp(`^${name}=[ \\t]*\\r?\\n?`, "m"), "");
  text = `${text.replace(/\s*$/, "")}\n${name}=${value}\n`;
  console.log(`${name}: dopisano`);
}
writeFileSync(file, text);
