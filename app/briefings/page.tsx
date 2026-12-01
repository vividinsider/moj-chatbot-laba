import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { czasPolski } from "@/lib/briefing-config";
import { listBriefings, type BriefingRow } from "@/lib/briefings";
import PageNav from "../page-nav";

const STATUS_CLASS = {
  ok: "badge-ok",
  częściowy: "badge-warn",
  "w toku": "badge-warn",
  błąd: "badge-error",
} as const;

// Linki w treści pochodzą z kanału RSS. Zamieniamy na odnośniki tylko adresy https.
function withLinks(text: string) {
  return text.split(/(https:\/\/\S+)/g).map((part, index) =>
    part.startsWith("https://") ? (
      <a key={index} href={part} target="_blank" rel="noreferrer">
        Otwórz artykuł
      </a>
    ) : (
      part
    ),
  );
}

export default async function BriefingsPage() {
  // Wpisy są wspólne, ale czytamy je dopiero po sprawdzeniu zalogowanej osoby.
  const { user } = await getCurrentUser();
  if (!user) redirect("/login?next=/briefings");

  let rows: BriefingRow[] = [];
  let error = "";
  try {
    rows = await listBriefings();
  } catch (cause) {
    console.error(cause);
    error = "Nie udało się wczytać briefingów.";
  }

  return (
    <main className="chat dashboard">
      <PageNav title="Briefingi" subtitle="To, co agent zrobił sam. Wpisy są wspólne dla wszystkich zalogowanych." />
      {error && <p className="error">{error}</p>}
      {!error && !rows.length && <p className="muted">Nie ma jeszcze żadnych wpisów.</p>}
      <div className="triage-cards">
        {rows.map((row, index) => (
          <details key={row.id} className="card briefing" open={index === 0}>
            <summary>
              <strong>{czasPolski(row.created_at)}</strong>
              <span className="tool-label">{row.trigger_type}</span>
              <span className={`badge ${STATUS_CLASS[row.status] ?? "badge-warn"}`}>{row.status}</span>
              {row.attempts > 1 && <small className="muted">próba {row.attempts}</small>}
            </summary>
            <div className="briefing-content">{withLinks(row.content)}</div>
          </details>
        ))}
      </div>
    </main>
  );
}
