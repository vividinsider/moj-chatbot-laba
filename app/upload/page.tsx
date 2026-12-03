import { redirect } from "next/navigation";
import KnowledgeUpload from "../knowledge-upload";
import PageNav from "../page-nav";
import { getCurrentUser } from "@/lib/auth";
import { isAdmin, logSecurityEvent } from "@/lib/security";

export default async function UploadPage() {
  const { user } = await getCurrentUser();
  if (!user) redirect("/login?next=/upload");
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", "wejście na /upload bez uprawnień");
    return (
      <main className="chat dashboard">
        <PageNav title="Baza wiedzy" subtitle="Dokumenty dodaje administrator." />
        <p className="error">Brak dostępu.</p>
      </main>
    );
  }
  return <KnowledgeUpload />;
}
