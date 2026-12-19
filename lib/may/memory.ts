import "server-only";

import { and, desc, eq, isNull } from "drizzle-orm";
import { type CanonicalTier, memoryLimitForTier } from "@/lib/auth/plan";
import { dbReady } from "@/lib/db/queries/connection";
import { chat, type UserMemory, userMemory } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import type { MayWriteCategoriesConfig } from "@/lib/may/contracts";
import { evaluateMayToolPermission } from "@/lib/may/permissions";

/**
 * Couche de mémoire partagée entre Chat, Agent, Plan et May (`UserMemory`).
 *
 * Règles d'écriture par mode :
 * - `plan`  : LECTURE SEULE stricte — aucune écriture mémoire n'est jamais tolérée.
 * - `may`   : écriture selon `MaySettings.writeCategories.memory` (suppression
 *             toujours soumise à approbation explicite).
 * - `chat`  : écriture selon les règles existantes du Chat.
 * - `agent` : écriture selon les approbations Agent.
 */

export type MemoryModeOrigin = "chat" | "agent" | "plan" | "may";

export type SharedMemoryItem = {
  confidence: number;
  content: string;
  createdAt: string;
  id: string;
  isEnabled: boolean;
  isImportant: boolean;
  kind: "fact" | "preference" | "interest";
  lastConfirmedAt: string | null;
  origin: "declared" | "inferred" | "manual" | "chat" | "agent" | "may";
  sourceExcerpt: string | null;
  sourceMessageId: string | null;
  status: "active" | "suppressed" | "archived";
};

export function canModeWriteSharedMemory(params: {
  action: "add" | "update" | "delete";
  mayWriteCategories?: MayWriteCategoriesConfig;
  mode: MemoryModeOrigin;
}): { allowed: boolean; reason: string; requiresApproval?: boolean } {
  if (params.mode === "plan") {
    return {
      allowed: false,
      reason:
        "Le mode Plan est strictement en lecture seule : aucune écriture mémoire n'est autorisée.",
    };
  }

  if (params.mode === "may") {
    if (params.action === "delete") {
      return {
        allowed: false,
        reason:
          "La suppression d'un souvenir par May requiert toujours votre approbation explicite.",
        requiresApproval: true,
      };
    }
    const evalRes = evaluateMayToolPermission({
      category: "memory",
      effect: "write_non_destructive",
      writeCategories: params.mayWriteCategories ?? {
        documents: true,
        mcp: true,
        memory: true,
        plugins: true,
        reminders: true,
        skills: true,
      },
    });
    if (evalRes.decision === "allow") {
      return { allowed: true, reason: evalRes.reason };
    }
    return {
      allowed: false,
      reason: evalRes.reason,
      requiresApproval: true,
    };
  }

  return { allowed: true, reason: "Écriture mémoire autorisée pour ce mode." };
}

export function serializeSharedMemory(row: UserMemory): SharedMemoryItem {
  return {
    confidence: Number(row.confidence ?? 1),
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    isEnabled: row.isEnabled,
    isImportant: row.isImportant,
    kind: (row.kind as SharedMemoryItem["kind"]) ?? "fact",
    lastConfirmedAt: row.lastConfirmedAt
      ? row.lastConfirmedAt.toISOString()
      : null,
    origin: (row.origin as SharedMemoryItem["origin"]) ?? "manual",
    sourceExcerpt: row.sourceExcerpt ?? null,
    sourceMessageId: row.sourceMessageId ?? null,
    status: (row.status as SharedMemoryItem["status"]) ?? "active",
  };
}

export async function listSharedMemoriesForMay(params: {
  includeDisabled?: boolean;
  userId: string;
}): Promise<SharedMemoryItem[]> {
  const db = await dbReady();
  const conditions = [
    eq(userMemory.userId, params.userId),
    isNull(userMemory.agentId),
    isNull(userMemory.projectId),
    eq(userMemory.status, "active"),
  ];
  if (!params.includeDisabled) {
    conditions.push(eq(userMemory.isEnabled, true));
  }

  const rows = await db
    .select()
    .from(userMemory)
    .where(and(...conditions))
    .orderBy(desc(userMemory.isImportant), desc(userMemory.createdAt))
    .limit(200);

  return rows.map(serializeSharedMemory);
}

export async function getSharedMemoryContextLines(
  userId: string
): Promise<string[]> {
  const items = await listSharedMemoriesForMay({
    includeDisabled: false,
    userId,
  });
  return items.slice(0, 45).map((item) => item.content);
}

export async function createSharedMemoryFromMay(params: {
  confidence?: number;
  content: string;
  isImportant?: boolean;
  kind?: "fact" | "preference" | "interest";
  origin?: "declared" | "inferred" | "manual" | "may";
  sourceExcerpt?: string | null;
  sourceMessageId?: string | null;
  tier: CanonicalTier;
  userId: string;
}): Promise<
  | { memory: SharedMemoryItem; ok: true }
  | { code: "empty" | "limit_reached"; message: string; ok: false }
> {
  const clean = params.content.replaceAll("\u0000", "").trim();
  if (!clean) {
    return {
      code: "empty",
      message: "Le contenu du souvenir ne peut pas être vide.",
      ok: false,
    };
  }

  const limit = memoryLimitForTier(params.tier);
  const db = await dbReady();
  const existing = await db
    .select({ content: userMemory.content, id: userMemory.id })
    .from(userMemory)
    .where(
      and(
        eq(userMemory.userId, params.userId),
        isNull(userMemory.agentId),
        isNull(userMemory.projectId),
        eq(userMemory.status, "active")
      )
    );

  // Déduplication douce sur contenu identique
  const duplicate = existing.find(
    (row) => row.content.trim().toLowerCase() === clean.toLowerCase()
  );
  if (duplicate) {
    const [updated] = await db
      .update(userMemory)
      .set({ lastConfirmedAt: new Date(), updatedAt: new Date() })
      .where(eq(userMemory.id, duplicate.id))
      .returning();
    if (updated) {
      return { memory: serializeSharedMemory(updated), ok: true };
    }
  }

  if (existing.length >= limit) {
    return {
      code: "limit_reached",
      message: `La limite de ${limit} souvenirs pour votre forfait est atteinte.`,
      ok: false,
    };
  }

  const now = new Date();
  const [inserted] = await db
    .insert(userMemory)
    .values({
      agentId: null,
      confidence: params.confidence ?? 1,
      content: clean.slice(0, 2000),
      isEnabled: true,
      isImportant: params.isImportant ?? false,
      kind: params.kind ?? "fact",
      lastConfirmedAt: now,
      origin: params.origin ?? "may",
      projectId: null,
      sourceExcerpt: params.sourceExcerpt?.slice(0, 300) ?? null,
      sourceMessageId: params.sourceMessageId ?? null,
      status: "active",
      userId: params.userId,
    })
    .returning();

  await recordMayAuditEvent({
    action: "memory_created",
    detail: {
      kind: params.kind ?? "fact",
      memoryId: inserted.id,
      origin: params.origin ?? "may",
    },
    userId: params.userId,
  });

  return { memory: serializeSharedMemory(inserted), ok: true };
}

export async function updateSharedMemoryFromSettings(params: {
  content?: string;
  id: string;
  isEnabled?: boolean;
  isImportant?: boolean;
  kind?: "fact" | "preference" | "interest";
  userId: string;
}): Promise<SharedMemoryItem | null> {
  const db = await dbReady();
  const [updated] = await db
    .update(userMemory)
    .set({
      ...(typeof params.content === "string" && params.content.trim()
        ? { content: params.content.trim().slice(0, 2000) }
        : {}),
      ...(typeof params.isEnabled === "boolean"
        ? { isEnabled: params.isEnabled }
        : {}),
      ...(typeof params.isImportant === "boolean"
        ? { isImportant: params.isImportant }
        : {}),
      ...(params.kind ? { kind: params.kind } : {}),
      lastConfirmedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(eq(userMemory.id, params.id), eq(userMemory.userId, params.userId))
    )
    .returning();

  return updated ? serializeSharedMemory(updated) : null;
}

export async function deleteSharedMemoryForUser(params: {
  id: string;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const deleted = await db
    .delete(userMemory)
    .where(
      and(eq(userMemory.id, params.id), eq(userMemory.userId, params.userId))
    )
    .returning({ id: userMemory.id });
  return deleted.length > 0;
}

/**
 * Vérification défensive serveur : garantit qu'un chat en mode `plan` ne peut
 * jamais effectuer d'écriture mémoire, même par appel direct d'outil.
 */
export async function isChatInReadOnlyPlanMode(
  chatId: string
): Promise<boolean> {
  const db = await dbReady();
  const [row] = await db
    .select({ mode: chat.mode })
    .from(chat)
    .where(eq(chat.id, chatId))
    .limit(1);
  return row?.mode === "plan";
}
