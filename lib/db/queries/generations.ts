import "server-only";

import { and, count, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import {
  DEFAULT_AUDIO_MODEL,
  DEFAULT_AUDIO_VOICE,
  DEFAULT_IMAGE_MODEL,
} from "@/lib/ai/catalog/media-defaults";
import {
  dailyTranscriptionUsage,
  type MprojectsImageGenerations,
  type MprojectsSpeechGenerations,
  maiDailyImageUsage,
  mprojectsImageGenerations,
  mprojectsSpeechGenerations,
  weeklySpeechUsage,
} from "../schema";
import { dbReady } from "./connection";

// Une réservation `pending` qui survit plus de 5 min sans heartbeat correspond
// à un worker interrompu : tant qu'elle est en `confirming` ou dotée d'un
// heartbeat récent, elle reste protégée (BUG-07).
const IMAGE_RESERVATION_TTL_MS = 5 * 60 * 1000;

/** Jour courant explicite en UTC (`YYYY-MM-DD`), indépendant du fuseau DB. */
export function utcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Acquiert un verrou consultatif transactionnel dans un ordre déterministe
 * pour toutes les formes d'identité d'un même compte (BUG-06).
 */
async function acquireSortedQuotaLocks(
  tx: { execute: (query: ReturnType<typeof sql>) => Promise<unknown> },
  prefix: string,
  keys: string[]
): Promise<void> {
  const sorted = [...new Set(keys)].sort();
  for (const key of sorted) {
    const lockKey = `${prefix}:${key}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
  }
}

// Pagination bornée et entière : un `page=1.5` produisait un OFFSET décimal,
// donc une erreur SQL.
function resolvePagination(params: { page?: number; limit?: number }) {
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  const limit = Math.min(
    100,
    Math.max(1, Math.floor(Number(params.limit) || 20))
  );
  return { limit, offset: (page - 1) * limit };
}

// Les lignes de génération sont sérialisées ici vers le contrat public snake_case.
function toPublicImage(row: MprojectsImageGenerations) {
  return {
    ...row,
    created_at: row.createdAt?.toISOString(),
    image_url: row.imageUrl,
    negative_prompt: row.negativePrompt,
    user_id: row.userId,
  };
}

function toPublicSpeech(row: MprojectsSpeechGenerations) {
  return {
    ...row,
    audio_url: row.audioUrl,
    character_count: row.characterCount,
    created_at: row.createdAt?.toISOString(),
    id: String(row.id),
    input_text: row.inputText,
    tokens_count: row.tokensCount,
    user_id: row.userId,
  };
}

// Lundi 00:00 UTC de la semaine courante : borne de réinitialisation des quotas
// hebdomadaires (cf. lib/plans/usage-engine.ts).
export function getUtcWeekStart(now: Date = new Date()): Date {
  const day = now.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset)
  );
}

function weekStartKey(): string {
  return getUtcWeekStart().toISOString().slice(0, 10);
}

// Estimation historique du backend Speech : ~3,5 caractères par token.
export function estimateSpeechTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 3.5));
}

// Déduplique les clés d'identité d'un compte (id, e-mail, pseudo).
function normalizeUserKeys(
  userIdOrKeys: string | Array<string | null | undefined>
): string[] {
  const raw = Array.isArray(userIdOrKeys) ? userIdOrKeys : [userIdOrKeys];
  const keys: string[] = [];
  for (const candidate of raw) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (trimmed && !keys.includes(trimmed)) {
      keys.push(trimmed);
    }
  }
  return keys;
}

// Filtre historique conservé pour les diagnostics/backfill : inclut `confirming`
// et les réservations `pending` avec heartbeat récent (BUG-07).
function _buildTodayImageUsageFilter(keys: string[], now: Date = new Date()) {
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const staleCutoff = new Date(now.getTime() - IMAGE_RESERVATION_TTL_MS);
  const ownerFilter =
    keys.length === 1
      ? eq(mprojectsImageGenerations.userId, keys[0])
      : inArray(mprojectsImageGenerations.userId, keys);

  return and(
    ownerFilter,
    gte(mprojectsImageGenerations.createdAt, today),
    or(
      eq(mprojectsImageGenerations.status, "completed"),
      eq(mprojectsImageGenerations.status, "confirming"),
      and(
        eq(mprojectsImageGenerations.status, "pending"),
        or(
          gte(mprojectsImageGenerations.heartbeatAt, staleCutoff),
          gte(mprojectsImageGenerations.createdAt, staleCutoff)
        )
      )
    )
  );
}

// Consommation Speech de la semaine. Les lignes historiques sont indexées par
// identifiant, e-mail ou nom d'utilisateur : on additionne les clés fournies.
export async function getWeeklySpeechUsage(
  userKeys: Array<string | null | undefined>
): Promise<{ requestsCount: number; tokensUsed: number }> {
  const keys = normalizeUserKeys(userKeys);
  if (keys.length === 0) {
    return { requestsCount: 0, tokensUsed: 0 };
  }
  const db = await dbReady();
  const rows = await db
    .select({
      requestsCount: sql<string>`coalesce(sum(${weeklySpeechUsage.requestsCount}), 0)`,
      tokensUsed: sql<string>`coalesce(sum(${weeklySpeechUsage.tokensUsed}), 0)`,
    })
    .from(weeklySpeechUsage)
    .where(
      and(
        inArray(weeklySpeechUsage.userId, keys),
        eq(weeklySpeechUsage.weekStart, weekStartKey())
      )
    );
  return {
    requestsCount: Number(rows[0]?.requestsCount ?? 0),
    tokensUsed: Number(rows[0]?.tokensUsed ?? 0),
  };
}

// Incrément atomique (upsert) de la consommation Speech hebdomadaire.
export async function addWeeklySpeechUsage(
  userId: string,
  tokens: number
): Promise<void> {
  const db = await dbReady();
  await db
    .insert(weeklySpeechUsage)
    .values({
      requestsCount: 1,
      tokensUsed: tokens,
      userId,
      weekStart: weekStartKey(),
    })
    .onConflictDoUpdate({
      set: {
        requestsCount: sql`${weeklySpeechUsage.requestsCount} + 1`,
        tokensUsed: sql`${weeklySpeechUsage.tokensUsed} + ${tokens}`,
        updatedAt: new Date(),
      },
      target: [weeklySpeechUsage.userId, weeklySpeechUsage.weekStart],
    });
}

export type SpeechQuotaReservationResult =
  | {
      limit: number;
      ok: true;
      used: number;
      weekStart: string;
    }
  | {
      limit: number;
      ok: false;
      used: number;
    };

/**
 * Réservation atomique du quota Speech hebdomadaire AVANT tout appel externe
 * (BUG-001 & BUG-003). Le verrou consultatif transactionnel sérialise les
 * requêtes concurrentes du même compte, y compris quand la ligne hebdomadaire
 * n'existe pas encore.
 */
export async function reserveWeeklySpeechQuota(params: {
  tokens: number;
  userId: string;
  userKeys: Array<string | null | undefined>;
  weeklyLimit: number;
}): Promise<SpeechQuotaReservationResult> {
  const db = await dbReady();
  const weekStart = weekStartKey();
  const keys = normalizeUserKeys([params.userId, ...params.userKeys]);
  if (keys.length === 0) {
    keys.push(params.userId);
  }

  return db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "speech_quota", keys);

    const rows = await tx
      .select({
        tokensUsed: sql<string>`coalesce(sum(${weeklySpeechUsage.tokensUsed}), 0)`,
      })
      .from(weeklySpeechUsage)
      .where(
        and(
          inArray(weeklySpeechUsage.userId, keys),
          eq(weeklySpeechUsage.weekStart, weekStart)
        )
      );

    const currentUsed = Number(rows[0]?.tokensUsed ?? 0);
    if (
      params.weeklyLimit > 0 &&
      currentUsed + params.tokens > params.weeklyLimit
    ) {
      return {
        limit: params.weeklyLimit,
        ok: false as const,
        used: currentUsed,
      };
    }

    await tx
      .insert(weeklySpeechUsage)
      .values({
        requestsCount: 1,
        tokensUsed: params.tokens,
        userId: params.userId,
        weekStart,
      })
      .onConflictDoUpdate({
        set: {
          requestsCount: sql`${weeklySpeechUsage.requestsCount} + 1`,
          tokensUsed: sql`${weeklySpeechUsage.tokensUsed} + ${params.tokens}`,
          updatedAt: new Date(),
        },
        target: [weeklySpeechUsage.userId, weeklySpeechUsage.weekStart],
      });

    return {
      limit: params.weeklyLimit,
      ok: true as const,
      used: currentUsed + params.tokens,
      weekStart,
    };
  });
}

/**
 * Libération atomique d'une réservation Speech en cas d'échec du fournisseur
 * externe ou de réponse audio vide.
 */
export async function releaseWeeklySpeechQuota(params: {
  tokens: number;
  userId: string;
  userKeys?: Array<string | null | undefined>;
  weekStart?: string;
}): Promise<void> {
  const db = await dbReady();
  const weekStart = params.weekStart ?? weekStartKey();
  const keys = normalizeUserKeys([params.userId, ...(params.userKeys ?? [])]);

  await db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "speech_quota", keys);
    await tx
      .update(weeklySpeechUsage)
      .set({
        requestsCount: sql`GREATEST(0, ${weeklySpeechUsage.requestsCount} - 1)`,
        tokensUsed: sql`GREATEST(0, ${weeklySpeechUsage.tokensUsed} - ${params.tokens})`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(weeklySpeechUsage.userId, params.userId),
          eq(weeklySpeechUsage.weekStart, weekStart)
        )
      );
  });
}

export type TranscriptionQuotaReservationResult =
  | {
      limitSeconds: number;
      ok: true;
      usageDate: string;
      usedSeconds: number;
    }
  | {
      limitSeconds: number;
      ok: false;
      usageDate: string;
      usedSeconds: number;
    };

/**
 * Réservation atomique du quota journalier de secondes transcrites (BUG-08),
 * jour UTC explicite, indépendant de l'historique et verrouillé sur l'ensemble
 * trié des clés d'identité.
 */
export async function reserveDailyTranscriptionQuota(params: {
  dailyLimitMinutes: number;
  seconds: number;
  userId: string;
  userKeys?: Array<string | null | undefined>;
  now?: Date;
}): Promise<TranscriptionQuotaReservationResult> {
  const db = await dbReady();
  const usageDate = utcDayKey(params.now);
  const safeSeconds = Math.max(1, Math.ceil(params.seconds));
  const limitSeconds = Math.max(0, Math.floor(params.dailyLimitMinutes * 60));
  const keys = normalizeUserKeys([params.userId, ...(params.userKeys ?? [])]);
  if (keys.length === 0) {
    keys.push(params.userId);
  }

  return db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "transcription_quota", keys);

    const rows = await tx
      .select({
        secondsUsed: sql<string>`coalesce(sum(${dailyTranscriptionUsage.secondsUsed}), 0)`,
      })
      .from(dailyTranscriptionUsage)
      .where(
        and(
          inArray(dailyTranscriptionUsage.userId, keys),
          eq(dailyTranscriptionUsage.usageDate, usageDate)
        )
      );

    const usedSeconds = Number(rows[0]?.secondsUsed ?? 0);
    if (limitSeconds > 0 && usedSeconds + safeSeconds > limitSeconds) {
      return {
        limitSeconds,
        ok: false as const,
        usageDate,
        usedSeconds,
      };
    }

    await tx
      .insert(dailyTranscriptionUsage)
      .values({
        secondsUsed: safeSeconds,
        updatedAt: new Date(),
        usageDate,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          secondsUsed: sql`${dailyTranscriptionUsage.secondsUsed} + ${safeSeconds}`,
          updatedAt: new Date(),
        },
        target: [
          dailyTranscriptionUsage.userId,
          dailyTranscriptionUsage.usageDate,
        ],
      });

    return {
      limitSeconds,
      ok: true as const,
      usageDate,
      usedSeconds: usedSeconds + safeSeconds,
    };
  });
}

/**
 * Libère une réservation de secondes de transcription sur son jour UTC d'origine.
 */
export async function releaseDailyTranscriptionQuota(params: {
  seconds: number;
  usageDate?: string;
  userId: string;
  userKeys?: Array<string | null | undefined>;
}): Promise<void> {
  const safeSeconds = Math.max(0, Math.ceil(params.seconds));
  if (safeSeconds <= 0) {
    return;
  }
  const db = await dbReady();
  const usageDate = params.usageDate ?? utcDayKey();
  const keys = normalizeUserKeys([params.userId, ...(params.userKeys ?? [])]);

  await db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "transcription_quota", keys);
    await tx
      .update(dailyTranscriptionUsage)
      .set({
        secondsUsed: sql`GREATEST(0, ${dailyTranscriptionUsage.secondsUsed} - ${safeSeconds})`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(dailyTranscriptionUsage.userId, params.userId),
          eq(dailyTranscriptionUsage.usageDate, usageDate)
        )
      );
  });
}

export async function getImageGenerations(params: {
  userId: string;
  page?: number;
  limit?: number;
}) {
  const db = await dbReady();
  const { limit, offset } = resolvePagination(params);
  const completedFilter = and(
    eq(mprojectsImageGenerations.userId, params.userId),
    eq(mprojectsImageGenerations.status, "completed")
  );

  const [items, totalCount] = await Promise.all([
    db
      .select()
      .from(mprojectsImageGenerations)
      .where(completedFilter)
      .orderBy(desc(mprojectsImageGenerations.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: count() })
      .from(mprojectsImageGenerations)
      .where(completedFilter),
  ]);

  return {
    items: items.map(toPublicImage),
    total: totalCount[0]?.count ?? items.length,
  };
}

export async function countTodayImageGenerations(
  userIdOrKeys: string | Array<string | null | undefined>,
  now?: Date
): Promise<number> {
  const keys = normalizeUserKeys(userIdOrKeys);
  if (keys.length === 0) {
    return 0;
  }
  const db = await dbReady();
  const usageDate = utcDayKey(now);
  const res = await db
    .select({
      imagesUsed: sql<string>`coalesce(sum(${maiDailyImageUsage.imagesUsed}), 0)`,
    })
    .from(maiDailyImageUsage)
    .where(
      and(
        inArray(maiDailyImageUsage.userId, keys),
        eq(maiDailyImageUsage.usageDate, usageDate)
      )
    );

  return Number(res[0]?.imagesUsed ?? 0);
}

export type ImageQuotaReservationResult =
  | {
      limit: number;
      ok: true;
      reservationId: string;
      usageDate: string;
      used: number;
    }
  | {
      limit: number;
      ok: false;
      usageDate: string;
      used: number;
    };

/**
 * Réservation atomique d'une unité de quota d'image journalier AVANT l'appel
 * externe (BUG-01, BUG-06, BUG-07). Le compteur vit dans `mai_daily_image_usage`
 * (jamais décrémenté par la suppression d'historique) et porte explicitement
 * son jour UTC (`usageDate`).
 */
export async function reserveDailyImageQuota(params: {
  dailyLimit: number;
  height?: number;
  model?: string;
  negativePrompt?: string | null;
  now?: Date;
  prompt: string;
  title?: string;
  userId: string;
  userKeys?: Array<string | null | undefined>;
  width?: number;
}): Promise<ImageQuotaReservationResult> {
  const db = await dbReady();
  const now = params.now ?? new Date();
  const usageDate = utcDayKey(now);
  const keys = normalizeUserKeys([params.userId, ...(params.userKeys ?? [])]);
  if (keys.length === 0) {
    keys.push(params.userId);
  }

  return db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "image_quota", keys);

    const res = await tx
      .select({
        creditBonus: sql<string>`coalesce(sum(${maiDailyImageUsage.creditBonus}), 0)`,
        imagesUsed: sql<string>`coalesce(sum(${maiDailyImageUsage.imagesUsed}), 0)`,
      })
      .from(maiDailyImageUsage)
      .where(
        and(
          inArray(maiDailyImageUsage.userId, keys),
          eq(maiDailyImageUsage.usageDate, usageDate)
        )
      );

    const usedToday = Number(res[0]?.imagesUsed ?? 0);
    const creditBonus = Number(res[0]?.creditBonus ?? 0);
    const effectiveLimit =
      params.dailyLimit > 0 ? params.dailyLimit + creditBonus : 0;
    if (effectiveLimit > 0 && usedToday >= effectiveLimit) {
      return {
        limit: params.dailyLimit,
        ok: false as const,
        usageDate,
        used: usedToday,
      };
    }

    await tx
      .insert(maiDailyImageUsage)
      .values({
        creditBonus: 0,
        imagesUsed: 1,
        updatedAt: now,
        usageDate,
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: {
          imagesUsed: sql`${maiDailyImageUsage.imagesUsed} + 1`,
          updatedAt: now,
        },
        target: [maiDailyImageUsage.userId, maiDailyImageUsage.usageDate],
      });

    const inserted = await tx
      .insert(mprojectsImageGenerations)
      .values({
        heartbeatAt: now,
        height: params.height ?? 1024,
        imageUrl: "",
        model: params.model ?? DEFAULT_IMAGE_MODEL,
        negativePrompt: params.negativePrompt ?? null,
        prompt: params.prompt,
        quotaDate: usageDate,
        status: "pending",
        title: params.title ?? null,
        userId: params.userId,
        width: params.width ?? 1024,
      })
      .returning({ id: mprojectsImageGenerations.id });

    const reservationId = inserted[0]?.id;
    if (!reservationId) {
      throw new Error("Impossible de créer la réservation de quota image.");
    }

    return {
      limit: params.dailyLimit,
      ok: true as const,
      reservationId,
      usageDate,
      used: usedToday + 1,
    };
  });
}

/**
 * Met à jour le heartbeat d'une réservation d'image en cours pour empêcher
 * son expiration pendant un traitement long (BUG-07).
 */
export async function touchImageGenerationReservation(params: {
  reservationId: string;
  status?: "confirming" | "pending";
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const updated = await db
    .update(mprojectsImageGenerations)
    .set({
      heartbeatAt: new Date(),
      ...(params.status ? { status: params.status } : {}),
    })
    .where(
      and(
        eq(mprojectsImageGenerations.id, params.reservationId),
        eq(mprojectsImageGenerations.userId, params.userId),
        inArray(mprojectsImageGenerations.status, ["pending", "confirming"])
      )
    )
    .returning({ id: mprojectsImageGenerations.id });
  return updated.length > 0;
}

/**
 * Confirme une réservation d'image après succès du fournisseur.
 * Vérifie le nombre de lignes mises à jour (`confirmed`) : même si la
 * confirmation échoue après livraison, le compteur `mai_daily_image_usage`
 * reste incrémenté (BUG-07).
 */
export async function confirmImageGenerationReservation(params: {
  imageUrl: string;
  reservationId: string;
  userId: string;
}): Promise<{ confirmed: boolean }> {
  const db = await dbReady();
  const updated = await db
    .update(mprojectsImageGenerations)
    .set({
      heartbeatAt: new Date(),
      imageUrl: params.imageUrl,
      status: "completed",
    })
    .where(
      and(
        eq(mprojectsImageGenerations.id, params.reservationId),
        eq(mprojectsImageGenerations.userId, params.userId),
        inArray(mprojectsImageGenerations.status, ["pending", "confirming"])
      )
    )
    .returning({ id: mprojectsImageGenerations.id });
  return { confirmed: updated.length > 0 };
}

/**
 * Libère une réservation `pending` en cas d'échec fournisseur AVANT livraison.
 * Idempotent : le compteur `mai_daily_image_usage` n'est décrémenté que si la
 * ligne `pending` a réellement été supprimée, et sur le jour UTC de réservation.
 */
export async function releaseImageGenerationReservation(params: {
  reservationId: string;
  usageDate?: string;
  userId: string;
  userKeys?: Array<string | null | undefined>;
}): Promise<void> {
  const db = await dbReady();
  const keys = normalizeUserKeys([params.userId, ...(params.userKeys ?? [])]);
  await db.transaction(async (tx) => {
    await acquireSortedQuotaLocks(tx, "image_quota", keys);
    const deleted = await tx
      .delete(mprojectsImageGenerations)
      .where(
        and(
          eq(mprojectsImageGenerations.id, params.reservationId),
          eq(mprojectsImageGenerations.userId, params.userId),
          eq(mprojectsImageGenerations.status, "pending")
        )
      )
      .returning({
        id: mprojectsImageGenerations.id,
        quotaDate: mprojectsImageGenerations.quotaDate,
      });

    if (deleted.length === 0) {
      return;
    }

    const targetDate = deleted[0]?.quotaDate ?? params.usageDate ?? utcDayKey();
    await tx
      .update(maiDailyImageUsage)
      .set({
        imagesUsed: sql`GREATEST(0, ${maiDailyImageUsage.imagesUsed} - 1)`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(maiDailyImageUsage.userId, params.userId),
          eq(maiDailyImageUsage.usageDate, targetDate)
        )
      );
  });
}

export async function recordImageGeneration(params: {
  userId: string;
  prompt: string;
  imageUrl: string;
  negativePrompt?: string | null;
  model?: string;
  width?: number;
  height?: number;
  title?: string;
}) {
  const db = await dbReady();
  const inserted = await db
    .insert(mprojectsImageGenerations)
    .values({
      height: params.height ?? 1024,
      imageUrl: params.imageUrl,
      model: params.model ?? DEFAULT_IMAGE_MODEL,
      negativePrompt: params.negativePrompt ?? null,
      prompt: params.prompt,
      status: "completed",
      title: params.title ?? null,
      userId: params.userId,
      width: params.width ?? 1024,
    })
    .returning();

  return inserted[0];
}

export async function deleteImageGeneration(params: {
  userId: string;
  id?: string | null;
  purgeAll?: boolean;
}) {
  const db = await dbReady();
  if (params.purgeAll) {
    const deleted = await db
      .delete(mprojectsImageGenerations)
      .where(eq(mprojectsImageGenerations.userId, params.userId))
      .returning({ id: mprojectsImageGenerations.id });
    return { count: deleted.length, success: true };
  }

  if (!params.id) {
    return { count: 0, success: false };
  }

  const deleted = await db
    .delete(mprojectsImageGenerations)
    .where(
      and(
        eq(mprojectsImageGenerations.id, params.id),
        eq(mprojectsImageGenerations.userId, params.userId)
      )
    )
    .returning({ id: mprojectsImageGenerations.id });

  return { count: deleted.length, success: deleted.length > 0 };
}

export async function updateImageGeneration(params: {
  userId: string;
  id: string;
  pinned?: boolean;
  title?: string;
}) {
  const db = await dbReady();
  const updates: { pinned?: boolean; title?: string } = {};
  if (params.pinned !== undefined) {
    updates.pinned = params.pinned;
  }
  if (params.title !== undefined) {
    updates.title = params.title.trim().slice(0, 200);
  }

  if (Object.keys(updates).length === 0) {
    return null;
  }

  const res = await db
    .update(mprojectsImageGenerations)
    .set(updates)
    .where(
      and(
        eq(mprojectsImageGenerations.id, params.id),
        eq(mprojectsImageGenerations.userId, params.userId)
      )
    )
    .returning();

  return res[0] ? toPublicImage(res[0]) : null;
}

export async function getSpeechGenerations(params: {
  userId: string;
  page?: number;
  limit?: number;
}) {
  const db = await dbReady();
  const { limit, offset } = resolvePagination(params);

  const [items, totalCount] = await Promise.all([
    db
      .select()
      .from(mprojectsSpeechGenerations)
      .where(eq(mprojectsSpeechGenerations.userId, params.userId))
      .orderBy(desc(mprojectsSpeechGenerations.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: count() })
      .from(mprojectsSpeechGenerations)
      .where(eq(mprojectsSpeechGenerations.userId, params.userId)),
  ]);

  return {
    items: items.map(toPublicSpeech),
    total: totalCount[0]?.count ?? items.length,
  };
}

export async function recordSpeechGeneration(params: {
  userId: string;
  inputText: string;
  audioUrl?: string | null;
  model?: string;
  voice?: string;
  characterCount?: number;
  tokensCount?: number;
  title?: string;
}) {
  const db = await dbReady();
  const inserted = await db
    .insert(mprojectsSpeechGenerations)
    .values({
      audioUrl: params.audioUrl ?? null,
      characterCount: params.characterCount ?? params.inputText.length,
      inputText: params.inputText,
      model: params.model ?? DEFAULT_AUDIO_MODEL,
      status: "completed",
      title: params.title ?? null,
      tokensCount:
        params.tokensCount ??
        Math.max(1, Math.ceil(params.inputText.length / 3.5)),
      userId: params.userId,
      voice: params.voice ?? DEFAULT_AUDIO_VOICE,
    })
    .returning();

  return inserted[0];
}

export async function deleteSpeechGeneration(params: {
  userId: string;
  id?: number | string | null;
  purgeAll?: boolean;
}) {
  const db = await dbReady();
  if (params.purgeAll) {
    const deleted = await db
      .delete(mprojectsSpeechGenerations)
      .where(eq(mprojectsSpeechGenerations.userId, params.userId))
      .returning({ id: mprojectsSpeechGenerations.id });
    return { count: deleted.length, success: true };
  }

  if (!params.id) {
    return { count: 0, success: false };
  }

  const deleted = await db
    .delete(mprojectsSpeechGenerations)
    .where(
      and(
        sql`${mprojectsSpeechGenerations.id}::text = ${String(params.id)}`,
        eq(mprojectsSpeechGenerations.userId, params.userId)
      )
    )
    .returning({ id: mprojectsSpeechGenerations.id });

  return { count: deleted.length, success: deleted.length > 0 };
}
