"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Link from "next/link";
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

type Metadata =
  | {
      fetchedAt?: string;
      modelId?: string;
      steps?: number;
      stoppedAtLimit?: boolean;
      maxSteps?: number;
      conversationId?: number;
    }
  | undefined;

type ToolPart = {
  type: string;
  toolName?: string;
  state?: string;
  output?: { image?: string; modelId?: string };
  errorText?: string;
};

const TOOL_LABELS: Record<string, string> = {
  wyszukiwanie: "🔎 wyszukiwanie",
  generujObraz: "🎨 obraz",
  wycenaKonsultacji: "🧮 wycena",
  cenaWWalucie: "💱 cena w walucie",
  pogoda: "🌤️ pogoda",
  waluty: "💶 waluty",
  swieta: "📅 święta",
  wikipedia: "📚 wikipedia",
  kalkulator: "➗ kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  diagnostyka: "🩺 diagnostyka",
  zapiszProfil: "🧠 pamięć",
  searchKnowledge: "📚 baza wiedzy",
};


type Output = Record<string, unknown>;

// Krótki opis wyniku narzędzia, pokazywany, gdy agent zatrzyma się na limicie kroków.
function summarizeOutput(name: string, output: Output) {
  if (output.ok === false || typeof output.blad === "string") return `błąd: ${String(output.blad)}`;
  switch (name) {
    case "pogoda":
      return `${output.miasto}: ${output.pogoda}, ${output.temperaturaMinC}–${output.temperaturaMaxC} °C`;
    case "waluty":
      return `1 ${output.waluta} = ${output.kursPLN} zł (NBP, ${output.dataKursu})`;
    case "kalkulator":
      return `wynik: ${output.wynik}`;
    case "wycenaKonsultacji":
      return `razem ${output.razemPLN} zł, do zapłaty ${output.doZaplatyPLN} zł`;
    case "cenaWWalucie":
      return `${output.kwotaPLN} zł = ${output.kwotaWWalucie} ${output.waluta}`;
    case "czas":
      return `${output.strefa}: ${output.czasNaMiejscu}`;
    case "wikipedia":
      return `${output.tytul}`;
    case "swieta":
      return `${Array.isArray(output.swieta) ? output.swieta.length : 0} dni wolnych`;
    case "notatki":
      return output.zapisano ? `zapisano: ${output.zapisano}` : `${output.liczbaNotatek} notatek`;
    default:
      return null;
  }
}

function collectedResults(message: UIMessage) {
  return (message.parts as ToolPart[])
    .map((part) => {
      const name = toolName(part);
      if (!name || part.state !== "output-available" || !part.output) return null;
      const summary = summarizeOutput(name, part.output as Output);
      return summary ? `${TOOL_LABELS[name] ?? name}: ${summary}` : null;
    })
    .filter((line): line is string => line !== null);
}

function formatFetchedAt(fetchedAt: string | undefined) {
  if (!fetchedAt) return null;
  return new Date(fetchedAt).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" });
}

function toolName(part: ToolPart) {
  if (part.type === "dynamic-tool") return part.toolName ?? null;
  return part.type.startsWith("tool-") ? part.type.slice(5) : null;
}

// Kolejne kroki agenta z nazwami użytych narzędzi, np. [["pogoda"], ["kalkulator"]].
function toolSteps(message: UIMessage) {
  const steps: string[][] = [];
  let current: string[] | null = null;

  for (const part of message.parts as ToolPart[]) {
    if (part.type === "step-start") {
      current = [];
      steps.push(current);
      continue;
    }
    const name = toolName(part);
    if (!name) continue;
    if (!current) {
      current = [];
      steps.push(current);
    }
    current.push(name);
  }

  const withTools = steps.filter((step) => step.length > 0);
  const usedSearch = withTools.some((step) => step.includes("wyszukiwanie"));
  if (!usedSearch && message.parts.some((part) => part.type === "source-url")) {
    withTools.unshift(["wyszukiwanie"]);
  }
  return withTools;
}

type KnowledgeMatch = { title: string; content: string; similarity: number };

// Fragmenty z bazy wiedzy, na których agent oparł odpowiedź.
function knowledgeMatches(message: UIMessage) {
  const matches: KnowledgeMatch[] = [];
  for (const part of message.parts as ToolPart[]) {
    const output = part.output as { fragmenty?: KnowledgeMatch[] } | undefined;
    if (part.type === "tool-searchKnowledge" && part.state === "output-available" && output?.fragmenty) {
      for (const match of output.fragmenty) {
        if (!matches.some((known) => known.content === match.content)) matches.push(match);
      }
    }
  }
  return matches;
}

// Odmowa z serwera przychodzi jako JSON {"error": "..."}: pokazujemy sam komunikat.
function serverMessage(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {}
  return error.message || "Coś poszło nie tak. Spróbuj ponownie.";
}

type ChatProps = {
  viewer: { email: string; name: string; avatarUrl: string | null; isAdmin: boolean };
  initialConversationId: number | null;
  initialMessages: UIMessage[];
};

export default function Chat({ viewer, initialConversationId, initialMessages }: ChatProps) {
  const [input, setInput] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Numer rozmowy w bazie: serwer nadaje go przy pierwszej wiadomości.
  const conversationIdRef = useRef<number | null>(initialConversationId);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/agent",
        body: () => ({ mode: "chat", conversationId: conversationIdRef.current }),
      }),
    [],
  );

  const { messages, sendMessage, status, error } = useChat({
    transport,
    messages: initialMessages,
    onFinish: ({ message }) => {
      const id = (message.metadata as Metadata)?.conversationId;
      if (id && id !== conversationIdRef.current) {
        conversationIdRef.current = id;
        // Adres wskazuje tę rozmowę, więc F5 wczyta właśnie ją.
        window.history.replaceState(null, "", `/?c=${id}`);
      }
    },
  });
  const isBusy = status === "submitted" || status === "streaming";

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setFileError("");
    setFile(null);
    if (!selected) return;

    if (!ALLOWED_IMAGE_TYPES.includes(selected.type)) {
      setFileError("Dozwolone są tylko zdjęcia JPG, PNG lub WEBP.");
      event.target.value = "";
      return;
    }
    if (selected.size > MAX_IMAGE_SIZE) {
      setFileError("Zdjęcie jest za duże (maksymalnie 4 MB).");
      event.target.value = "";
      return;
    }
    setFile(selected);
  }

  function clearFile() {
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.trim();
    if ((!text && !file) || isBusy) return;

    if (file && fileInputRef.current?.files) {
      sendMessage({ text: text || "Co widzisz na tym zdjęciu?", files: fileInputRef.current.files });
    } else {
      sendMessage({ text });
    }
    setInput("");
    clearFile();
  }

  async function handleLogout() {
    await fetch("/auth/signout", { method: "POST" });
    // replace: przycisk „Wstecz” nie wróci do danych poprzedniej osoby.
    window.location.replace("/login");
  }

  return (
    <main className="chat">
      <header className="chat-header">
        <div className="brand">
          <h1>Studio Nova</h1>
          <p>Asystent konsultacji: szkice odpowiedzi, wyceny, pogoda, kursy walut i obrazy.</p>
          <div className="viewer">
            {viewer.avatarUrl ? (
              <img className="avatar" src={viewer.avatarUrl} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="avatar avatar-letter">{viewer.name.charAt(0).toUpperCase()}</span>
            )}
            <span>
              <strong>{viewer.name}</strong> <small>{viewer.email}</small>
            </span>
          </div>
        </div>
        <nav className="header-actions">
          <Link className="button-ghost" href="/?nowa=1">
            Nowa rozmowa
          </Link>
          {viewer.isAdmin && (
            <Link className="button-ghost" href="/upload">
              Baza wiedzy
            </Link>
          )}
          <Link className="button-ghost" href="/history">
            Historia
          </Link>
          <Link className="button-ghost" href="/dashboard">
            Podróże
          </Link>
          <Link className="button-ghost" href="/analiza">
            Analiza
          </Link>
          <Link className="button-ghost" href="/email-triage">
            Triage
          </Link>
          <Link className="button-ghost" href="/misje">
            Misje
          </Link>
          {viewer.isAdmin && (
            <Link className="button-ghost" href="/admin/security">
              Bezpieczeństwo
            </Link>
          )}
          <Link className="button-ghost" href="/briefings">
            Briefingi
          </Link>
          <button type="button" className="button-ghost" onClick={handleLogout}>
            Wyloguj
          </button>
        </nav>
      </header>

      <section className="messages" aria-label="Rozmowa">
        {messages.length === 0 && (
          <p className="empty">Napisz pierwszą wiadomość, np. „Jaka będzie jutro pogoda w Lizbonie?”.</p>
        )}
        {messages.map((message) => {
          const metadata = message.metadata as Metadata;
          const sources = message.parts.filter((part) => part.type === "source-url");
          const fetchedAt = formatFetchedAt(metadata?.fetchedAt);
          const steps = message.role === "assistant" ? toolSteps(message) : [];
          const knowledge = message.role === "assistant" ? knowledgeMatches(message) : [];

          return (
            <div key={message.id} className={`message ${message.role}`}>
              {steps.length > 0 && (
                <ol className="steps" aria-label="Kroki agenta">
                  {steps.map((step, index) => (
                    <li key={index} className="tool-label">
                      {index + 1}. {step.map((name) => TOOL_LABELS[name] ?? name).join(" + ")}
                    </li>
                  ))}
                </ol>
              )}
              {message.parts.map((part, index) => {
                if (part.type === "text") return <span key={index}>{part.text}</span>;
                if (part.type === "file" && part.mediaType.startsWith("image/")) {
                  return <img key={index} className="thumbnail" src={part.url} alt="Wysłane zdjęcie" />;
                }
                const toolPart = part as ToolPart;
                if (toolPart.type === "tool-generujObraz") {
                  if (toolPart.state === "output-available" && toolPart.output?.image) {
                    return (
                      <span key={index} className="generated">
                        <img src={toolPart.output.image} alt="Wygenerowany obraz" />
                        <small className="model">model: {toolPart.output.modelId}</small>
                      </span>
                    );
                  }
                  if (toolPart.state === "output-error") {
                    return (
                      <span key={index} className="error">
                        Nie udało się wygenerować obrazu. Model obrazów może być teraz niedostępny.
                      </span>
                    );
                  }
                  return (
                    <span key={index} className="status">
                      Generuję obraz…
                    </span>
                  );
                }
                return null;
              })}
              {metadata?.stoppedAtLimit && (
                <div className="limit">
                  <strong>Zatrzymałem się po {metadata.maxSteps} krokach.</strong> Oto, co udało się ustalić:
                  <ul>
                    {collectedResults(message).map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {knowledge.length > 0 && (
                <div className="knowledge-sources">
                  <strong>Fragmenty z bazy wiedzy:</strong>
                  {knowledge.map((match, index) => (
                    <details key={index}>
                      <summary>
                        {match.title} · podobieństwo {Math.round(match.similarity * 100)}% · Pokaż fragment
                      </summary>
                      <blockquote>{match.content}</blockquote>
                    </details>
                  ))}
                </div>
              )}
              {sources.length > 0 && (
                <div className="sources">
                  <strong>Źródła:</strong>
                  <ul>
                    {sources.map((source) => (
                      <li key={source.sourceId}>
                        <a href={source.url} target="_blank" rel="noreferrer">
                          {source.title || source.url}
                        </a>
                      </li>
                    ))}
                  </ul>
                  {fetchedAt && <small>pobrano: {fetchedAt}</small>}
                </div>
              )}
              {message.role === "assistant" && metadata?.modelId && (
                <small className="model">
                  model: {metadata.modelId}
                  {metadata.steps ? ` · kroki: ${metadata.steps}` : ""}
                </small>
              )}
            </div>
          );
        })}
        {isBusy && <p className="status typing">Agent pisze…</p>}
        {error && <p className="error">{serverMessage(error)}</p>}
      </section>

      <div className="composer-area">
        {fileError && <p className="error">{fileError}</p>}
        {file && (
          <p className="status">
            Dołączone zdjęcie: {file.name}{" "}
            <button type="button" className="link-button" onClick={clearFile}>
              usuń
            </button>
          </p>
        )}

        <form className="composer" onSubmit={handleSubmit}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            hidden
          />
          <button
            type="button"
            className="button-ghost"
            onClick={() => fileInputRef.current?.click()}
            disabled={isBusy}
          >
            Dodaj zdjęcie
          </button>
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Napisz wiadomość…"
            aria-label="Wiadomość"
          />
          <button type="submit" className="button-primary" disabled={isBusy || (!input.trim() && !file)}>
            Wyślij
          </button>
        </form>
      </div>
    </main>
  );
}
