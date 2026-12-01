import { denied, hasSecret } from "@/lib/automation-auth";
import { createBriefing } from "@/lib/briefing";
import { czasPolski, dataPolska } from "@/lib/briefing-config";
import { claimEvent, finishEvent, insertBriefing, type Claim, type Trigger } from "@/lib/briefings";

// Vercel Cron wywołuje ten adres metodą GET. Bez pamięci podręcznej: każde wywołanie to nowa praca.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function summary(trigger: Trigger, status: string, extra: Record<string, unknown> = {}) {
  return { wyzwalacz: trigger, status, godzina: czasPolski(new Date()), ...extra };
}

export async function GET(req: Request) {
  if (!hasSecret(req, "CRON_SECRET")) return denied();

  const trigger: Trigger = req.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  let claim: Extract<Claim, { kind: "claimed" }> | null = null;

  try {
    // Harmonogram może zadzwonić dwa razy: jeden briefing „cron” na dzień.
    if (trigger === "cron") {
      const result = await claimEvent(`cron:${dataPolska()}`, trigger, null);
      if (result.kind !== "claimed") {
        const body = summary(trigger, result.kind === "done" ? "już jest" : "w toku", { id: result.id });
        console.log("Briefing:", JSON.stringify(body));
        return Response.json(body);
      }
      claim = result;
    }

    const briefing = await createBriefing();
    let id: number;
    if (claim) {
      await finishEvent(claim, briefing);
      id = claim.id;
    } else {
      id = (await insertBriefing(trigger, briefing)).id;
    }

    const body = summary(trigger, briefing.status, { id, ...(claim ? { proba: claim.attempts } : {}) });
    console.log("Briefing:", JSON.stringify(body));
    return Response.json({ ...body, tresc: briefing.content }, { status: briefing.status === "błąd" ? 502 : 200 });
  } catch (error) {
    console.error("Briefing nie powstał:", error);
    if (claim) {
      await finishEvent(claim, {
        status: "błąd",
        content: "Briefing nie powstał z powodu błędu serwera. Szczegóły są w logach.",
        sources: null,
      }).catch((saveError) => console.error("Nie udało się zapisać błędu:", saveError));
    }
    const message = error instanceof Error ? error.message : "nieznany błąd";
    return Response.json(summary(trigger, "błąd", { error: `Briefing nie powstał. ${message}` }), { status: 500 });
  }
}
