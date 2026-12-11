import "server-only";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import type { ArtifactKind } from "@/lib/artifacts/kinds";
import { readIdentityCandidates } from "@/lib/auth/identity-scope";
import { ChatbotError } from "@/lib/errors";
import {
  type DocumentProposal,
  document,
  documentProposal,
  type Suggestion,
  suggestion,
} from "../schema";
import { dbReady } from "./connection";

function documentOwnerFilter(userId: string, email?: string | null) {
  const candidates = readIdentityCandidates({ email, userId });
  if (candidates.length <= 1) {
    return eq(document.userId, candidates[0] ?? userId);
  }
  return inArray(document.userId, candidates);
}

function suggestionOwnerFilter(userId: string, email?: string | null) {
  const candidates = readIdentityCandidates({ email, userId });
  if (candidates.length <= 1) {
    return eq(suggestion.userId, candidates[0] ?? userId);
  }
  return inArray(suggestion.userId, candidates);
}

export async function saveDocument({
  id,
  title,
  kind,
  content,
  userId,
}: {
  id: string;
  title: string;
  kind: ArtifactKind;
  content: string;
  userId: string;
}) {
  try {
    const db = await dbReady();
    return await db
      .insert(document)
      .values({ content, createdAt: new Date(), id, kind, title, userId })
      .returning();
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateDocumentContent({
  id,
  content,
  userId,
  email,
}: {
  id: string;
  content: string;
  userId: string;
  email?: string | null;
}) {
  try {
    const db = await dbReady();
    const ownerFilter = documentOwnerFilter(userId, email);
    const docs = await db
      .select()
      .from(document)
      .where(and(eq(document.id, id), ownerFilter))
      .orderBy(desc(document.createdAt))
      .limit(1);

    const [latest] = docs;
    if (!latest) {
      throw new ChatbotError("not_found:database", "Document introuvable");
    }

    return await db
      .update(document)
      .set({ content })
      .where(
        and(
          eq(document.id, id),
          eq(document.createdAt, latest.createdAt),
          ownerFilter
        )
      )
      .returning();
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getDocumentsById({
  id,
  userId,
  email,
}: {
  id: string;
  userId: string;
  email?: string | null;
}) {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(document)
      .where(and(eq(document.id, id), documentOwnerFilter(userId, email)))
      .orderBy(asc(document.createdAt));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getDocumentById({
  id,
  userId,
  email,
}: {
  id: string;
  userId: string;
  email?: string | null;
}) {
  try {
    const db = await dbReady();
    const [selectedDocument] = await db
      .select()
      .from(document)
      .where(and(eq(document.id, id), documentOwnerFilter(userId, email)))
      .orderBy(desc(document.createdAt))
      .limit(1);
    return selectedDocument;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Rattache (ou retire) un livrable à un projet. Le filtrage par userId est
// appliqué ici : un livrable d'un autre utilisateur ne peut jamais être
// rattaché à un projet, même si l'identifiant est deviné.
export async function attachDocumentToProject({
  documentId,
  projectId,
  userId,
}: {
  documentId: string;
  projectId: string | null;
  userId: string;
}) {
  try {
    const db = await dbReady();
    const rows = await db
      .update(document)
      .set({ projectId })
      .where(and(eq(document.id, documentId), eq(document.userId, userId)))
      .returning();
    return rows.at(-1) ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getDocumentsByProject({
  projectId,
}: {
  projectId: string;
}) {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(document)
      .where(eq(document.projectId, projectId))
      .orderBy(desc(document.createdAt));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

/**
 * Supprime les versions d'un document postérieures à `timestamp`.
 *
 * `userId` est OBLIGATOIRE : la condition de propriété est répétée dans le
 * `WHERE` (défense en profondeur). Le contrôle de la route ne suffit pas — une
 * erreur d'ordre des conditions, ou un futur appelant, laisserait supprimer le
 * document d'un autre compte.
 */
export async function deleteDocumentsByIdAfterTimestamp({
  id,
  timestamp,
  userId,
  email,
}: {
  id: string;
  timestamp: Date;
  userId: string;
  email?: string | null;
}) {
  try {
    const db = await dbReady();
    const docOwner = documentOwnerFilter(userId, email);
    const sugOwner = suggestionOwnerFilter(userId, email);
    return await db.transaction(async (tx) => {
      await tx
        .delete(suggestion)
        .where(
          and(
            eq(suggestion.documentId, id),
            gt(suggestion.documentCreatedAt, timestamp),
            sugOwner
          )
        );

      return await tx
        .delete(document)
        .where(
          and(
            eq(document.id, id),
            gt(document.createdAt, timestamp),
            docOwner
          )
        )
        .returning();
    });
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function saveSuggestions({
  suggestions,
}: {
  suggestions: Suggestion[];
}) {
  try {
    const db = await dbReady();
    return await db.insert(suggestion).values(suggestions);
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getSuggestionsByDocumentId({
  documentId,
  userId,
  email,
}: {
  documentId: string;
  userId: string;
  email?: string | null;
}) {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(suggestion)
      .where(
        and(
          eq(suggestion.documentId, documentId),
          suggestionOwnerFilter(userId, email)
        )
      )
      .orderBy(asc(suggestion.createdAt), asc(suggestion.id));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// ------------------------------------------------------------------
// Propositions de modifications ciblées (DocumentProposal).
// Toutes les lectures/écritures filtrent par userId : un utilisateur ne peut
// jamais voir ni résoudre les propositions d'un autre compte.
// ------------------------------------------------------------------

export async function saveDocumentProposal({
  id,
  documentId,
  userId,
  chatId,
  ops,
  baseHash,
  description,
}: {
  id: string;
  documentId: string;
  userId: string;
  chatId: string | null;
  ops: unknown;
  baseHash: string;
  description: string | null;
}): Promise<DocumentProposal> {
  try {
    const db = await dbReady();
    const [row] = await db
      .insert(documentProposal)
      .values({ baseHash, chatId, description, documentId, id, ops, userId })
      .returning();
    return row;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getDocumentProposalById({
  id,
  userId,
}: {
  id: string;
  userId: string;
}): Promise<DocumentProposal | null> {
  try {
    const db = await dbReady();
    const [row] = await db
      .select()
      .from(documentProposal)
      .where(
        and(eq(documentProposal.id, id), eq(documentProposal.userId, userId))
      )
      .limit(1);
    return row ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getPendingProposalsByDocumentId({
  documentId,
  userId,
}: {
  documentId: string;
  userId: string;
}): Promise<DocumentProposal[]> {
  try {
    const db = await dbReady();
    return await db
      .select()
      .from(documentProposal)
      .where(
        and(
          eq(documentProposal.documentId, documentId),
          eq(documentProposal.userId, userId),
          eq(documentProposal.status, "pending")
        )
      )
      .orderBy(desc(documentProposal.createdAt));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function resolveDocumentProposal({
  id,
  status,
  userId,
}: {
  id: string;
  status: "accepted" | "rejected" | "stale";
  userId: string;
}): Promise<DocumentProposal | null> {
  try {
    const db = await dbReady();
    const rows = await db
      .update(documentProposal)
      .set({ resolvedAt: new Date(), status })
      .where(
        and(eq(documentProposal.id, id), eq(documentProposal.userId, userId))
      )
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}
