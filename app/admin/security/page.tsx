import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { czasPolski } from "@/lib/briefing-config";
import { isAdmin, logSecurityEvent } from "@/lib/security";
import { loadSecurityPanel } from "@/lib/security-panel";
import PageNav from "../../page-nav";

const KIND_CLASS: Record<string, string> = {
  "limit godzinowy": "badge-warn",
  "limit dzienny": "badge-warn",
  "brak dostępu": "badge-error",
};

function hours(minutes: number) {
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export default async function SecurityPage() {
  const { user } = await getCurrentUser();
  if (!user) redirect("/login?next=/admin/security");

  // Uprawnienia sprawdzamy na serwerze, ZANIM odczytamy jakiekolwiek dane.
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", "wejście na /admin/security bez uprawnień");
    return (
      <main className="chat dashboard">
        <PageNav title="Bezpieczeństwo" subtitle="Panel administratora." />
        <p className="error">Brak dostępu.</p>
      </main>
    );
  }

  let panel: Awaited<ReturnType<typeof loadSecurityPanel>> | null = null;
  let error = "";
  try {
    panel = await loadSecurityPanel();
  } catch (cause) {
    console.error(cause);
    error = "Nie udało się wczytać danych panelu. Sprawdź tabele api_usage i security_events.";
  }

  return (
    <main className="chat dashboard">
      <PageNav title="Bezpieczeństwo" subtitle="Blokady, limity i zużycie tokenów. Bez treści rozmów." />
      {error && <p className="error">{error}</p>}
      {panel && (
        <>
          <section className="summary">
            <h2>Limity</h2>
            <p>
              {panel.limits.hourly} wywołań na godzinę i {panel.limits.daily.toLocaleString("pl-PL")} tokenów dziennie
              na osobę.
            </p>
            <p className="muted">
              Bieżący dzień liczony od {czasPolski(panel.dayStart)}. Odnowienie: {czasPolski(panel.reset)}, za{" "}
              {hours(panel.minutesToReset)}.
            </p>
          </section>

          <section className="summary">
            <h2>Alerty dzisiaj</h2>
            {panel.alerts.length ? (
              <ul>
                {panel.alerts.map((alert, index) => (
                  <li key={index}>
                    <strong>{alert.email}</strong>: {alert.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Brak alertów.</p>
            )}
          </section>

          <section className="summary">
            <h2>Top użytkowników dzisiaj (tokeny)</h2>
            {panel.top.length ? (
              <div className="table-wrap">
                <table className="compare">
                  <thead>
                    <tr>
                      <th>Konto</th>
                      <th>Wywołania</th>
                      <th>Tokeny</th>
                      <th>% limitu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panel.top.map((row) => (
                      <tr key={row.email}>
                        <td>{row.email}</td>
                        <td>{row.calls}</td>
                        <td>{row.tokens.toLocaleString("pl-PL")}</td>
                        <td>{row.percent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Dziś nikt jeszcze nie korzystał z modelu.</p>
            )}
          </section>

          <section className="summary">
            <h2>Logi: 50 ostatnich zdarzeń</h2>
            {panel.events.length ? (
              <div className="table-wrap">
                <table className="compare">
                  <thead>
                    <tr>
                      <th>Czas</th>
                      <th>Konto</th>
                      <th>Rodzaj</th>
                      <th>Powód</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panel.events.map((event) => (
                      <tr key={event.id}>
                        <td>{czasPolski(event.created_at)}</td>
                        <td>{event.user_email ?? "—"}</td>
                        <td>
                          <span className={`badge ${KIND_CLASS[event.kind] ?? "badge-error"}`}>{event.kind}</span>
                        </td>
                        <td>{event.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Brak zablokowanych prób.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
