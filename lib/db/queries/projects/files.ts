import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { ChatbotError } from "@/lib/errors";
import { buildPrivateFileDownloadUrl } from "@/lib/storage/private-urls";
import { projectFile } from "../../schema";
import { dbReady } from "../connection";

// Fichiers d'un projet (l'appelant a vérifié l'accès).
// L'URL de stockage brute n'est jamais renvoyée : les objets sont privés et
// se lisent via la route proxy qui revérifie l'appartenance au projet.
export async function getProjectFiles({ projectId }: { projectId: string }) {
  try {
    const db = await dbReady();
    const rows = await db
      .select({
        contentType: projectFile.contentType,
        createdAt: projectFile.createdAt,
        extractedText: sql<
          string | null
        >`LEFT(${projectFile.extractedText}, 1)`,
        extractionStatus: projectFile.extractionStatus,
        fileName: projectFile.fileName,
        fileRef: projectFile.fileRef,
        fileSize: projectFile.fileSize,
        id: projectFile.id,
        storageUrl: projectFile.storageUrl,
        uploadedBy: projectFile.uploadedBy,
      })
      .from(projectFile)
      .where(eq(projectFile.projectId, projectId))
      .orderBy(desc(projectFile.createdAt));
    return rows.map((row) => ({
      ...row,
      storageUrl: row.fileRef
        ? buildPrivateFileDownloadUrl(row.fileRef)
        : row.storageUrl,
    }));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function createProjectFile({
  projectId,
  fileName,
  contentType,
  fileSize,
  uploadedBy,
  fileRef,
  storageUrl,
  extractionStatus = "pending",
  extractedText = null,
}: {
  projectId: string;
  fileName: string;
  contentType: string;
  fileSize?: number | null;
  uploadedBy: string;
  fileRef?: string | null;
  storageUrl: string;
  extractionStatus?: "pending" | "ready" | "unsupported" | "failed";
  extractedText?: string | null;
}) {
  try {
    const db = await dbReady();
    const [file] = await db
      .insert(projectFile)
      .values({
        contentType,
        extractedText,
        extractionStatus,
        fileName,
        fileRef,
        fileSize: fileSize ?? null,
        projectId,
        storageUrl,
        uploadedBy,
      })
      .returning();
    return file;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getProjectFileById({ id }: { id: string }) {
  try {
    const db = await dbReady();
    const [file] = await db
      .select()
      .from(projectFile)
      .where(eq(projectFile.id, id))
      .limit(1);
    return file ?? null;
  } catch {
    return null;
  }
}

export async function deleteProjectFile({ id }: { id: string }) {
  try {
    const db = await dbReady();
    const [deleted] = await db
      .delete(projectFile)
      .where(eq(projectFile.id, id))
      .returning();
    return deleted ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

// Contexte fichiers pour l'injection modèle : texte extrait complet, borné
// côté policy (lib/chat/project-files.ts), jamais exposé aux listes UI.
export async function getProjectFilesForInjection({
  projectId,
}: {
  projectId: string;
}) {
  try {
    const db = await dbReady();
    return await db
      .select({
        contentType: projectFile.contentType,
        createdAt: projectFile.createdAt,
        extractedText: projectFile.extractedText,
        extractionStatus: projectFile.extractionStatus,
        fileName: projectFile.fileName,
        fileSize: projectFile.fileSize,
        id: projectFile.id,
        storageUrl: projectFile.storageUrl,
      })
      .from(projectFile)
      .where(
        and(
          eq(projectFile.projectId, projectId),
          inArray(projectFile.extractionStatus, ["ready", "unsupported"])
        )
      )
      .orderBy(desc(projectFile.createdAt))
      .limit(50);
  } catch {
    return [];
  }
}
