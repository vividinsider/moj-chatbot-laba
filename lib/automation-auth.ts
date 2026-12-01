// Dostęp dla automatów (cron, webhook): nagłówek Authorization: Bearer <sekret>.
import { createHash, timingSafeEqual } from "node:crypto";

const hash = (text: string) => createHash("sha256").update(text).digest();

// Brak sekretu w konfiguracji to zawsze odmowa.
export function hasSecret(req: Request, name: "CRON_SECRET" | "WEBHOOK_SECRET") {
  const secret = process.env[name];
  const header = req.headers.get("authorization");
  if (!secret || !header) return false;
  return timingSafeEqual(hash(header), hash(`Bearer ${secret}`));
}

export function denied() {
  return Response.json({ error: "Brak dostępu." }, { status: 401 });
}
