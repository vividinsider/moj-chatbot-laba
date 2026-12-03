import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { checkDocument, isAdmin, logSecurityEvent } from "@/lib/security";
import { guardUsage } from "@/lib/usage";
import {
  deleteDocument,
  findDocumentByTitle,
  importDocument,
  listDocuments,
  MAX_DOCUMENT_LENGTH,
} from "@/lib/knowledge";

const importSchema = z.strictObject({
  title: z.string().trim().min(1, "Wpisz tytuł dokumentu.").max(120, "Tytuł jest za długi."),
  content: z
    .string()
    .trim()
    .min(1, "Wklej treść dokumentu.")
    .max(MAX_DOCUMENT_LENGTH, `Treść jest za długa (maksymalnie ${MAX_DOCUMENT_LENGTH} znaków).`),
  replace: z.boolean().default(false),
});

function fail(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function GET() {
  if (!(await getCurrentUser()).user) return fail("Sesja wygasła. Zaloguj się ponownie.", 401);
  try {
    return Response.json({ documents: await listDocuments() });
  } catch (error) {
    console.error(error);
    return fail("Nie udało się wczytać listy dokumentów.", 500);
  }
}

// Dodawać i usuwać dokumenty może tylko administrator (ADMIN_EMAILS). Sprawdzamy to na serwerze.
async function adminOnly() {
  const { user } = await getCurrentUser();
  if (!user) return { user: null, response: fail("Sesja wygasła. Zaloguj się ponownie.", 401) };
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", "próba zmiany bazy wiedzy bez uprawnień");
    return { user: null, response: fail("Brak dostępu: bazę wiedzy zmienia tylko administrator.", 403) };
  }
  return { user, response: null };
}

export async function POST(req: Request) {
  const { user, response } = await adminOnly();
  if (!user) return response;

  // Embeddingi to płatna usługa: ten sam limit co rozmowa, przed walidacją.
  const guard = await guardUsage(user, "baza wiedzy");
  if (!guard.ok) return guard.response;

  const parsed = importSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Nieprawidłowe dane.", 400);
  const { title, content, replace } = parsed.data;

  const check = checkDocument(`${title}
${content}`);
  if (!check.ok) {
    await logSecurityEvent(user, "odrzucony dokument", check.reason);
    return fail(check.message, 400);
  }

  try {
    const existing = await findDocumentByTitle(title);
    if (existing !== null && !replace) {
      return Response.json(
        { error: `Dokument „${title}” już jest w bazie.`, needsConfirmation: true },
        { status: 409 },
      );
    }

    const result = await guard.run(() => importDocument(title, content));
    // Nowa wersja jest zapisana, więc dopiero teraz usuwamy poprzednią.
    if (existing !== null) await deleteDocument(existing);

    return Response.json({ title, chunkCount: result.chunkCount, replaced: existing !== null });
  } catch (error) {
    console.error("Błąd importu dokumentu:", error);
    return fail(error instanceof Error ? error.message : "Nie udało się dodać dokumentu.", 500);
  }
}

export async function DELETE(req: Request) {
  const { user, response } = await adminOnly();
  if (!user) return response;
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return fail("Nieprawidłowy dokument.", 400);
  try {
    await deleteDocument(id);
    return Response.json({ ok: true });
  } catch (error) {
    console.error(error);
    return fail("Nie udało się usunąć dokumentu.", 500);
  }
}
