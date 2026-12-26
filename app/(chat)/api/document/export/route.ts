import { readIdentityCandidates } from "@/lib/auth/identity-scope";
import { requireUser } from "@/lib/auth/require-user";
import { getDocumentById } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import {
  buildExportFilename,
  DOCUMENT_EXPORT_MIME,
  markdownToDocx,
  markdownToHtml,
  markdownToPdf,
} from "@/lib/export/document-export";

const ALLOWED_FORMATS = ["html", "md", "docx", "pdf"] as const;
type ExportFormat = (typeof ALLOWED_FORMATS)[number];

/**
 * Export d'un Artifact textuel en Markdown, HTML ou DOCX.
 *
 * Sécurité : la route vérifie la session MAI ET la propriété du document
 * (comme GET /api/document) — aucun export croisé entre comptes.
 *
 * DOCX : import dynamique de `docx` uniquement sur ce chemin (pur JS,
 * runtime Node ; compatible Vercel, aucune dépendance native).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const formatParam = searchParams.get("format") ?? "md";

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre id est requis."
    ).toResponse();
  }

  const format = ALLOWED_FORMATS.find((f) => f === formatParam) as
    | ExportFormat
    | undefined;
  if (!format) {
    return new ChatbotError(
      "bad_request:api",
      `Format invalide. Formats autorisés : ${ALLOWED_FORMATS.join(", ")}.`
    ).toResponse();
  }

  const session = await requireUser();
  if (!session) {
    return new ChatbotError("unauthorized:document").toResponse();
  }
  const { user: maiUser, userId } = session;

  const doc = await getDocumentById({ email: maiUser.email, id, userId });
  if (!doc) {
    return new ChatbotError("not_found:document").toResponse();
  }

  // Seul `users.id` est une identité de propriété ; l'e-mail n'est toléré que
  // sous `CHAT_OWNER_LEGACY_MATCH` (voir `lib/auth/identity-scope.ts`).
  if (
    !readIdentityCandidates({ email: maiUser.email, userId }).includes(
      doc.userId
    )
  ) {
    return new ChatbotError("forbidden:document").toResponse();
  }

  const content = doc.content ?? "";
  const title = doc.title;

  if (format === "md") {
    return new Response(content, {
      headers: {
        "Content-Disposition": `attachment; filename="${buildExportFilename(title, "md")}"`,
        "Content-Type": DOCUMENT_EXPORT_MIME.md,
      },
      status: 200,
    });
  }

  if (format === "html") {
    const html = markdownToHtml(content, title);
    return new Response(html, {
      headers: {
        "Content-Disposition": `attachment; filename="${buildExportFilename(title, "html")}"`,
        "Content-Type": DOCUMENT_EXPORT_MIME.html,
      },
      status: 200,
    });
  }

  if (format === "pdf") {
    const bytes = await markdownToPdf(content, title);
    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "Content-Disposition": `attachment; filename="${buildExportFilename(title, "pdf")}"`,
        "Content-Type": DOCUMENT_EXPORT_MIME.pdf,
      },
      status: 200,
    });
  }

  // DOCX : seulement si le contenu s'y prête (documents textuels).
  if (doc.kind !== "text") {
    return new ChatbotError(
      "bad_request:api",
      "L'export DOCX est uniquement disponible pour les documents textuels."
    ).toResponse();
  }

  const bytes = await markdownToDocx(content, title);
  return new Response(bytes as unknown as BodyInit, {
    headers: {
      "Content-Disposition": `attachment; filename="${buildExportFilename(title, "docx")}"`,
      "Content-Type": DOCUMENT_EXPORT_MIME.docx,
    },
    status: 200,
  });
}
