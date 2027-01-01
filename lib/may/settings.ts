import "server-only";

import { eq } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { type MaySettings, maySettings } from "@/lib/db/schema";
import {
  DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
  DEFAULT_MAY_WRITE_CATEGORIES,
  MAY_CONNECTOR_ALERT_TYPES,
  MAY_CONNECTOR_WRITE_CATEGORIES,
  MAY_EMOJI_LEVELS,
  MAY_PROACTIVITY_LEVELS,
  MAY_REACTIONS_MODES,
  MAY_RESPONSE_LENGTHS,
  MAY_TONES,
  type MayConnectorAlertPrefs,
  type MayConnectorWriteCategoriesConfig,
  type MayEmojiLevel,
  type MayLifecycleState,
  type MayProactivityLevel,
  type MayReactionsMode,
  type MayResponseLength,
  type MaySettingsDTO,
  type MayTone,
  type MayWriteCategoriesConfig,
  resolveMayDisplayName,
} from "@/lib/may/contracts";
import { normalizeAlertTimeZone } from "@/lib/search/alerts-logic";

/**
 * Gestion des réglages May par utilisateur (`MaySettings`).
 *
 * Aucune ligne n'est créée pour un compte Free (vérifié par `requireMayAccess`
 * en amont). Toutes les valeurs sont normalisées en fail-safe.
 */

export function normalizeWriteCategories(
  raw: unknown
): MayWriteCategoriesConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_MAY_WRITE_CATEGORIES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    computer:
      typeof obj.computer === "boolean"
        ? obj.computer
        : DEFAULT_MAY_WRITE_CATEGORIES.computer,
    documents:
      typeof obj.documents === "boolean"
        ? obj.documents
        : DEFAULT_MAY_WRITE_CATEGORIES.documents,
    mcp:
      typeof obj.mcp === "boolean" ? obj.mcp : DEFAULT_MAY_WRITE_CATEGORIES.mcp,
    memory:
      typeof obj.memory === "boolean"
        ? obj.memory
        : DEFAULT_MAY_WRITE_CATEGORIES.memory,
    plugins:
      typeof obj.plugins === "boolean"
        ? obj.plugins
        : DEFAULT_MAY_WRITE_CATEGORIES.plugins,
    reminders:
      typeof obj.reminders === "boolean"
        ? obj.reminders
        : DEFAULT_MAY_WRITE_CATEGORIES.reminders,
    skills:
      typeof obj.skills === "boolean"
        ? obj.skills
        : DEFAULT_MAY_WRITE_CATEGORIES.skills,
  };
}

export function normalizeConnectorWriteCategories(
  raw: unknown
): MayConnectorWriteCategoriesConfig {
  const out: MayConnectorWriteCategoriesConfig = {
    ...DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
  };
  if (!raw || typeof raw !== "object") {
    return out;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of MAY_CONNECTOR_WRITE_CATEGORIES) {
    if (typeof obj[key] === "boolean") {
      out[key] = obj[key];
    }
  }
  return out;
}

export function normalizeConnectorAlertPrefs(
  raw: unknown
): MayConnectorAlertPrefs {
  const out: MayConnectorAlertPrefs = {
    ...DEFAULT_MAY_CONNECTOR_ALERT_PREFS,
  };
  if (!raw || typeof raw !== "object") {
    return out;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of MAY_CONNECTOR_ALERT_TYPES) {
    if (typeof obj[key] === "boolean") {
      out[key] = obj[key];
    }
  }
  return out;
}

export function serializeMaySettings(row: MaySettings): MaySettingsDTO {
  return {
    connectorAlertPrefs: normalizeConnectorAlertPrefs(row.connectorAlertPrefs),
    connectorWriteCategories: normalizeConnectorWriteCategories(
      row.connectorWriteCategories
    ),
    displayName: resolveMayDisplayName(row.displayName),
    emojiLevel: (MAY_EMOJI_LEVELS as readonly string[]).includes(row.emojiLevel)
      ? (row.emojiLevel as MayEmojiLevel)
      : "balanced",
    frozenAt: row.frozenAt ? row.frozenAt.toISOString() : null,
    graceEndsAt: row.graceEndsAt ? row.graceEndsAt.toISOString() : null,
    lastOpenedDate: row.lastOpenedDate ?? null,
    lifecycleState: row.lifecycleState as MayLifecycleState,
    mayReactionsMode: (MAY_REACTIONS_MODES as readonly string[]).includes(
      row.mayReactionsMode
    )
      ? (row.mayReactionsMode as MayReactionsMode)
      : "discreet",
    onboardingCompletedAt: row.onboardingCompletedAt
      ? row.onboardingCompletedAt.toISOString()
      : null,
    proactivityLevel: (MAY_PROACTIVITY_LEVELS as readonly string[]).includes(
      row.proactivityLevel
    )
      ? (row.proactivityLevel as MayProactivityLevel)
      : "balanced",
    quotaAlertPercent: Math.min(
      99,
      Math.max(50, Number(row.quotaAlertPercent ?? 80))
    ),
    responseLength: (MAY_RESPONSE_LENGTHS as readonly string[]).includes(
      row.responseLength
    )
      ? (row.responseLength as MayResponseLength)
      : "balanced",
    timezone: normalizeAlertTimeZone(row.timezone),
    tone: (MAY_TONES as readonly string[]).includes(row.tone)
      ? (row.tone as MayTone)
      : "warm_natural",
    writeCategories: normalizeWriteCategories(row.writeCategories),
  };
}

export async function getMaySettings(
  userId: string
): Promise<MaySettings | null> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(maySettings)
    .where(eq(maySettings.userId, userId))
    .limit(1);
  return row ?? null;
}

export async function getOrCreateMaySettings(
  userId: string
): Promise<MaySettings> {
  const db = await dbReady();
  const [inserted] = await db
    .insert(maySettings)
    .values({
      userId,
      writeCategories: { ...DEFAULT_MAY_WRITE_CATEGORIES },
    })
    .onConflictDoNothing({ target: maySettings.userId })
    .returning();

  if (inserted) {
    return inserted;
  }

  const [existing] = await db
    .select()
    .from(maySettings)
    .where(eq(maySettings.userId, userId))
    .limit(1);

  if (!existing) {
    throw new Error("Impossible de créer ou charger les réglages May.");
  }
  return existing;
}

export type MaySettingsPatch = {
  connectorAlertPrefs?: MayConnectorAlertPrefs;
  connectorWriteCategories?: Partial<MayConnectorWriteCategoriesConfig>;
  displayName?: string | null;
  emojiLevel?: MayEmojiLevel;
  mayReactionsMode?: MayReactionsMode;
  proactivityLevel?: MayProactivityLevel;
  quotaAlertPercent?: number;
  responseLength?: MayResponseLength;
  timezone?: string;
  tone?: MayTone;
  writeCategories?: Partial<MayWriteCategoriesConfig>;
};

export async function updateMaySettings(
  userId: string,
  patch: MaySettingsPatch
): Promise<MaySettings> {
  const current = await getOrCreateMaySettings(userId);
  const nextWriteCategories: MayWriteCategoriesConfig = patch.writeCategories
    ? {
        ...normalizeWriteCategories(current.writeCategories),
        ...patch.writeCategories,
      }
    : normalizeWriteCategories(current.writeCategories);

  const nextConnectorWrites: MayConnectorWriteCategoriesConfig =
    patch.connectorWriteCategories
      ? {
          ...normalizeConnectorWriteCategories(
            current.connectorWriteCategories
          ),
          ...patch.connectorWriteCategories,
        }
      : normalizeConnectorWriteCategories(current.connectorWriteCategories);

  const nextConnectorAlerts: MayConnectorAlertPrefs = patch.connectorAlertPrefs
    ? {
        ...normalizeConnectorAlertPrefs(current.connectorAlertPrefs),
        ...patch.connectorAlertPrefs,
      }
    : normalizeConnectorAlertPrefs(current.connectorAlertPrefs);

  const normalizedDisplayName =
    patch.displayName === undefined
      ? undefined
      : (() => {
          if (patch.displayName === null) return null;
          const cleaned = resolveMayDisplayName(patch.displayName);
          return cleaned === "May" && !patch.displayName.trim()
            ? null
            : cleaned;
        })();

  const db = await dbReady();
  const [updated] = await db
    .update(maySettings)
    .set({
      ...(normalizedDisplayName === undefined
        ? {}
        : { displayName: normalizedDisplayName }),
      ...(patch.emojiLevel ? { emojiLevel: patch.emojiLevel } : {}),
      ...(patch.mayReactionsMode
        ? { mayReactionsMode: patch.mayReactionsMode }
        : {}),
      ...(patch.proactivityLevel
        ? { proactivityLevel: patch.proactivityLevel }
        : {}),
      ...(typeof patch.quotaAlertPercent === "number"
        ? {
            quotaAlertPercent: Math.min(
              99,
              Math.max(50, Math.round(patch.quotaAlertPercent))
            ),
          }
        : {}),
      ...(patch.responseLength ? { responseLength: patch.responseLength } : {}),
      ...(patch.timezone
        ? { timezone: normalizeAlertTimeZone(patch.timezone) }
        : {}),
      ...(patch.tone ? { tone: patch.tone } : {}),
      connectorAlertPrefs: nextConnectorAlerts,
      connectorWriteCategories: nextConnectorWrites,
      updatedAt: new Date(),
      writeCategories: nextWriteCategories,
    })
    .where(eq(maySettings.userId, userId))
    .returning();

  return updated ?? current;
}
