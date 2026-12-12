import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { ChatbotError } from "@/lib/errors";
import { customCommand } from "../schema";
import * as connection from "./connection";
import { getDb } from "./connection";

function getCommandReadDb() {
  const hasDbUrl = Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
  if (hasDbUrl && typeof connection.getHttpDb === "function") {
    return connection.getHttpDb();
  }
  return getDb();
}

// ==========================================
// CUSTOM COMMANDS (section Configuration)
// ==========================================

export async function createCustomCommand({
  userId,
  ...data
}: {
  userId: string;
  kind: "slash" | "mention";
  trigger: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  actionType: "mcp" | "agent" | "skill" | "prompt" | "tools" | "navigation";
  payload?: Record<string, unknown>;
  enabled?: boolean;
  pinned?: boolean;
}) {
  try {
    const database = await getDb();
    const [created] = await database
      .insert(customCommand)
      .values({
        actionType: data.actionType,
        color: data.color ?? "#6366f1",
        description: data.description ?? "",
        enabled: data.enabled ?? true,
        icon: data.icon ?? "zap",
        kind: data.kind,
        name: data.name,
        payload: (data.payload ?? {}) as any,
        pinned: data.pinned ?? false,
        trigger: data.trigger,
        userId,
      })
      .returning();
    return created ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getCustomCommandsByUserId({
  userId,
  kind,
}: {
  userId: string;
  kind?: "slash" | "mention";
}) {
  try {
    const database = getCommandReadDb();
    const conditions = kind
      ? and(eq(customCommand.userId, userId), eq(customCommand.kind, kind))
      : eq(customCommand.userId, userId);
    return database
      .select()
      .from(customCommand)
      .where(conditions)
      .orderBy(desc(customCommand.pinned), asc(customCommand.trigger));
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function getCustomCommandById({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  try {
    const database = getCommandReadDb();
    const [found] = await database
      .select()
      .from(customCommand)
      .where(and(eq(customCommand.id, id), eq(customCommand.userId, userId)));
    return found ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function updateCustomCommand({
  id,
  userId,
  data,
}: {
  id: string;
  userId: string;
  data: Partial<{
    name: string;
    description: string;
    icon: string;
    color: string;
    trigger: string;
    actionType: "mcp" | "agent" | "skill" | "prompt" | "tools" | "navigation";
    payload: Record<string, unknown>;
    enabled: boolean;
    pinned: boolean;
  }>;
}) {
  try {
    const database = await getDb();
    const [updated] = await database
      .update(customCommand)
      .set({
        ...data,
        ...(data.payload === undefined ? {} : { payload: data.payload as any }),
        updatedAt: new Date(),
      })
      .where(and(eq(customCommand.id, id), eq(customCommand.userId, userId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function deleteCustomCommand({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  try {
    const database = await getDb();
    const [deleted] = await database
      .delete(customCommand)
      .where(and(eq(customCommand.id, id), eq(customCommand.userId, userId)))
      .returning();
    return deleted ?? null;
  } catch (error) {
    throw new ChatbotError("bad_request:database", { cause: error });
  }
}

export async function incrementCustomCommandUsage({
  id,
  userId,
}: {
  id: string;
  userId: string;
}) {
  try {
    const database = await getDb();
    await database
      .update(customCommand)
      .set({ usageCount: sql`${customCommand.usageCount} + 1` })
      .where(and(eq(customCommand.id, id), eq(customCommand.userId, userId)));
  } catch {
    /* non critique */
  }
}
