import { denied, hasSecret } from "@/lib/automation-auth";
import { claimEvent, finishEvent } from "@/lib/briefings";
import { describeModelError } from "@/lib/llm";
import { MAX_BODY_LENGTH, parseEvent, reactToEvent } from "@/lib/webhook";

export const maxDuration = 60;

function fail(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(req: Request) {
  // Najpierw sekret, potem kształt danych, dopiero na końcu baza i model.
  if (!hasSecret(req, "WEBHOOK_SECRET")) return denied();

  const text = await req.text();
  if (text.length > MAX_BODY_LENGTH) return fail("Zdarzenie jest za duże.", 413);
  const parsed = parseEvent(text);
  if (!parsed.ok) return fail(parsed.error, 400);
  const { event } = parsed;

  try {
    const claim = await claimEvent(`webhook:${event.event_id}`, "webhook", event);
    if (claim.kind === "done") {
      return Response.json({ status: "powtórka", id: claim.id, info: "To zdarzenie zostało już obsłużone." });
    }
    if (claim.kind === "running") {
      return Response.json({ status: "w toku", id: claim.id, info: "To zdarzenie jest właśnie obsługiwane." }, { status: 202 });
    }

    try {
      const content = await reactToEvent(event);
      await finishEvent(claim, { status: "ok", content, sources: event });
      return Response.json({ status: "ok", id: claim.id, proba: claim.attempts, tresc: content });
    } catch (error) {
      console.error("Błąd reakcji na zdarzenie:", error);
      // Wpis „błąd” zostaje jako ślad próby. Ponowne wysłanie tego zdarzenia spróbuje jeszcze raz.
      await finishEvent(claim, {
        status: "błąd",
        content: `Reakcja na zdarzenie nie powstała. ${describeModelError(error)}`,
        sources: event,
      });
      return fail("Reakcja nie powstała. Wyślij zdarzenie ponownie.", 502);
    }
  } catch (error) {
    console.error("Błąd webhooka:", error);
    return fail("Nie udało się zapisać zdarzenia.", 500);
  }
}
