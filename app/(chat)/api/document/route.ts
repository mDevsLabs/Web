import { z } from "zod";
import type { ArtifactKind } from "@/components/chat/artifact";
import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/api/bounded-body";
import { readIdentityCandidates } from "@/lib/auth/identity-scope";
import { requireUser } from "@/lib/auth/require-user";
import {
  deleteDocumentsByIdAfterTimestamp,
  getDocumentsById,
  saveDocument,
  updateDocumentContent,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

/**
 * L'e-mail n'est une variante de propriété que sous `CHAT_OWNER_LEGACY_MATCH`.
 * Une comparaison directe à `maiUser.email` faisait reconnaître un document à
 * qui recevait l'adresse après sa libération.
 */
function ownsDocument(
  owner: string,
  userId: string,
  email: string | null | undefined
): boolean {
  return readIdentityCandidates({ email, userId }).includes(owner);
}

const documentSchema = z.object({
  content: z.string(),
  isManualEdit: z.boolean().optional(),
  kind: z.enum(["text", "code", "image", "sheet", "html"]),
  title: z.string(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre id est manquant."
    ).toResponse();
  }

  const session = await requireUser();

  if (!session) {
    return new ChatbotError("unauthorized:document").toResponse();
  }
  const { user: maiUser, userId } = session;

  const documents = await getDocumentsById({
    email: maiUser.email,
    id,
    userId,
  });
  const [doc] = documents;

  if (!doc) {
    return new ChatbotError("not_found:document").toResponse();
  }

  if (!ownsDocument(doc.userId, userId, maiUser.email)) {
    return new ChatbotError("forbidden:document").toResponse();
  }

  return Response.json(documents, { status: 200 });
}

export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre id est requis."
    ).toResponse();
  }

  const session = await requireUser();

  if (!session) {
    return new ChatbotError("not_found:document").toResponse();
  }
  const { user: maiUser, userId } = session;

  let content: string;
  let title: string;
  let kind: ArtifactKind;
  let isManualEdit: boolean | undefined;

  const bodyResult = await readBoundedJson(request, BODY_LIMITS.RICH_CONTENT);
  if (!bodyResult.ok) {
    if (bodyResult.reason === "too_large") {
      return payloadTooLargeResponse();
    }
    return new ChatbotError(
      "bad_request:api",
      "Corps de requête invalide."
    ).toResponse();
  }

  try {
    ({ content, isManualEdit, kind, title } = documentSchema.parse(
      bodyResult.data
    ));
  } catch {
    return new ChatbotError(
      "bad_request:api",
      "Corps de requête invalide."
    ).toResponse();
  }

  const documents = await getDocumentsById({
    email: maiUser.email,
    id,
    userId,
  });

  if (documents.length > 0) {
    const [doc] = documents;

    if (!ownsDocument(doc.userId, userId, maiUser.email)) {
      return new ChatbotError("forbidden:document").toResponse();
    }
  }

  if (isManualEdit && documents.length > 0) {
    const result = await updateDocumentContent({
      content,
      email: maiUser.email,
      id,
      userId,
    });
    return Response.json(result, { status: 200 });
  }

  const savedDoc = await saveDocument({
    content,
    id,
    kind,
    title,
    userId,
  });

  return Response.json(savedDoc, { status: 200 });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const timestamp = searchParams.get("timestamp");

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre id est requis."
    ).toResponse();
  }

  if (!timestamp) {
    return new ChatbotError(
      "bad_request:api",
      "Le paramètre timestamp est requis."
    ).toResponse();
  }

  const session = await requireUser();

  if (!session) {
    return new ChatbotError("unauthorized:document").toResponse();
  }
  const { user: maiUser, userId } = session;

  const documents = await getDocumentsById({
    email: maiUser.email,
    id,
    userId,
  });
  const [doc] = documents;

  // Fail-closed : un document absent n'est PAS « probablement à moi ». L'ancienne
  // condition `doc && …` sautait le contrôle quand `doc` était nul et
  // poursuivait vers la suppression.
  if (!doc) {
    return new ChatbotError("not_found:document").toResponse();
  }

  // Propriété évaluée par la frontière d'identité centrale : en mode strict,
  // seul `users.id` est accepté ; la tolérance e-mail/pseudonyme n'existe que
  // sous `CHAT_OWNER_LEGACY_MATCH=true`. On ne compare plus directement à
  // `maiUser.email`.
  const ownerCandidates = readIdentityCandidates({
    email: maiUser.email,
    userId,
    username: maiUser.username,
  });
  if (!ownerCandidates.includes(String(doc.userId))) {
    return new ChatbotError("forbidden:document").toResponse();
  }

  const parsedTimestamp = new Date(timestamp);

  if (Number.isNaN(parsedTimestamp.getTime())) {
    return new ChatbotError(
      "bad_request:api",
      "Horodatage invalide."
    ).toResponse();
  }

  const documentsDeleted = await deleteDocumentsByIdAfterTimestamp({
    email: maiUser.email,
    id,
    timestamp: parsedTimestamp,
    userId,
  });

  return Response.json(documentsDeleted, { status: 200 });
}
