import "server-only";

import { and, eq } from "drizzle-orm";
import { parseCanonicalTier } from "@/lib/auth/plan";
import { dbReady } from "@/lib/db/queries/connection";
import { mayFeatureFlag } from "@/lib/db/schema";

/**
 * Feature flag serveur de May :
 * - Interrupteur d'urgence : `MAY_ENABLED=false` (ou `0`/`off`) ou entrée DB
 *   `scope = 'global'` avec `enabled = false`.
 * - Ouverture 1.0.0 : activée par défaut pour tous les forfaits payants
 *   (`plus`, `pro`, `max`). Peut être restreinte à un sous-ensemble via
 *   `MAY_PUBLIC_TIERS` (ex. `"pro,max"`) ou gérée finement via `MayFeatureFlag`
 *   (`scope = 'tier'` ou `scope = 'user'`).
 * - Dérogations individuelles : `MAY_ALLOWED_USER_IDS` / `MAY_ALLOWED_EMAILS`
 *   ou entrée DB `scope = 'user'`.
 */

const DISABLED_FLAG_VALUES = new Set([
  "0",
  "désactivé",
  "disabled",
  "false",
  "inactif",
  "no",
  "non",
  "off",
]);

function parseCsvEnv(name: string): Set<string> {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

export type MayFlagEvaluation = {
  allowed: boolean;
  reason:
    | "global_disabled"
    | "user_override_denied"
    | "user_allowed"
    | "tier_allowed"
    | "not_enrolled";
};

export async function evaluateMayFeatureFlag(params: {
  email?: string | null;
  tier?: string | null;
  userId: string;
}): Promise<MayFlagEvaluation> {
  const envEnabled = process.env.MAY_ENABLED?.trim().toLowerCase();
  if (envEnabled && DISABLED_FLAG_VALUES.has(envEnabled)) {
    return { allowed: false, reason: "global_disabled" };
  }

  const normalizedUserId = params.userId.trim().toLowerCase();
  const normalizedEmail = (params.email ?? "").trim().toLowerCase();
  const canonicalTier = parseCanonicalTier(params.tier);

  // Lecture des surcharges DB (tolérante si la table n'existe pas encore en test).
  let dbFlags: Array<{
    enabled: boolean;
    scope: string;
    targetKey: string;
  }> = [];
  try {
    const db = await dbReady();
    dbFlags = await db
      .select({
        enabled: mayFeatureFlag.enabled,
        scope: mayFeatureFlag.scope,
        targetKey: mayFeatureFlag.targetKey,
      })
      .from(mayFeatureFlag);
  } catch {
    dbFlags = [];
  }

  const globalFlag = dbFlags.find(
    (f) => f.scope === "global" && f.targetKey.toLowerCase() === "may"
  );
  if (globalFlag && !globalFlag.enabled) {
    return { allowed: false, reason: "global_disabled" };
  }

  // 1. Surcharge DB par utilisateur (userId ou email)
  const userDbFlag = dbFlags.find(
    (f) =>
      f.scope === "user" &&
      (f.targetKey.toLowerCase() === normalizedUserId ||
        (normalizedEmail && f.targetKey.toLowerCase() === normalizedEmail))
  );
  if (userDbFlag) {
    return userDbFlag.enabled
      ? { allowed: true, reason: "user_allowed" }
      : { allowed: false, reason: "user_override_denied" };
  }

  // 2. Allowlist environnement par compte (dogfooding / accès anticipé)
  const allowedUserIds = parseCsvEnv("MAY_ALLOWED_USER_IDS");
  const allowedEmails = parseCsvEnv("MAY_ALLOWED_EMAILS");
  if (
    allowedUserIds.has(normalizedUserId) ||
    (normalizedEmail && allowedEmails.has(normalizedEmail))
  ) {
    return { allowed: true, reason: "user_allowed" };
  }

  // 3. Forfaits payants (plus, pro, max — jamais free)
  if (canonicalTier && canonicalTier !== "free") {
    const tierDbFlag = dbFlags.find(
      (f) =>
        f.scope === "tier" &&
        f.targetKey.toLowerCase() === canonicalTier.toLowerCase()
    );
    if (tierDbFlag) {
      return tierDbFlag.enabled
        ? { allowed: true, reason: "tier_allowed" }
        : { allowed: false, reason: "not_enrolled" };
    }

    // 4. Restriction explicite par forfait (`MAY_PUBLIC_TIERS`, ex. `"pro,max"`).
    // Si la variable est absente ou vide en 1.0.0, tous les forfaits payants
    // (Plus, Pro, Max) ont accès par défaut dès lors que May n'est pas coupée.
    const rawPublicTiers = process.env.MAY_PUBLIC_TIERS?.trim();
    if (rawPublicTiers) {
      const publicTiers = parseCsvEnv("MAY_PUBLIC_TIERS");
      if (publicTiers.has(canonicalTier) || globalFlag?.enabled) {
        return { allowed: true, reason: "tier_allowed" };
      }
      return { allowed: false, reason: "not_enrolled" };
    }

    return { allowed: true, reason: "tier_allowed" };
  }

  return { allowed: false, reason: "not_enrolled" };
}

export async function listMayFeatureFlags() {
  const db = await dbReady();
  return db.select().from(mayFeatureFlag);
}

export async function upsertMayFeatureFlag(params: {
  enabled: boolean;
  note?: string | null;
  scope: "global" | "tier" | "user";
  targetKey: string;
  updatedBy: string;
}) {
  const db = await dbReady();
  const normalizedTarget = params.targetKey.trim().toLowerCase();
  const [row] = await db
    .insert(mayFeatureFlag)
    .values({
      enabled: params.enabled,
      note: params.note ?? null,
      scope: params.scope,
      targetKey: normalizedTarget,
      updatedAt: new Date(),
      updatedBy: params.updatedBy,
    })
    .onConflictDoUpdate({
      set: {
        enabled: params.enabled,
        note: params.note ?? null,
        updatedAt: new Date(),
        updatedBy: params.updatedBy,
      },
      target: [mayFeatureFlag.scope, mayFeatureFlag.targetKey],
    })
    .returning();
  return row;
}

export async function deleteMayFeatureFlag(params: {
  scope: "global" | "tier" | "user";
  targetKey: string;
}) {
  const db = await dbReady();
  const normalizedTarget = params.targetKey.trim().toLowerCase();
  const deleted = await db
    .delete(mayFeatureFlag)
    .where(
      and(
        eq(mayFeatureFlag.scope, params.scope),
        eq(mayFeatureFlag.targetKey, normalizedTarget)
      )
    )
    .returning();
  return deleted.length > 0;
}
