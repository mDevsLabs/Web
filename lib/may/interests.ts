import "server-only";

import { generateText } from "ai";
import { and, desc, eq, sql } from "drizzle-orm";
import { getInternalModelId } from "@/lib/ai/internal-models";
import { getLanguageModel } from "@/lib/ai/providers";
import type { CanonicalTier } from "@/lib/auth/plan";
import { recordTokenUsage } from "@/lib/db/queries/chats";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type MayInterest,
  mayInterest,
  message,
  userMemory,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import { createSharedMemoryFromMay } from "@/lib/may/memory";

/**
 * Gestion des centres d'intérêt déclarés, manuels et déduits silencieusement
 * par May (`MayInterest` + liaison éventuelle `UserMemory`).
 *
 * Règles produit impératives :
 * 1. Catégories sensibles STRICTEMENT INTERDITES en déduction :
 *    santé, politique, religion, orientation sexuelle, finances personnelles,
 *    localisation précise, origines ethniques/syndicales ou équivalents.
 * 2. Chaque intérêt déduit porte sa source exacte (`sourceMessageId`,
 *    `sourceMessageExcerpt`, `sourceMessageDate`, `confidence`).
 * 3. Supprimer un intérêt déduit le passe en `status = 'suppressed'` : il ne
 *    pourra jamais être redéduit depuis la même source ni pour la même clé.
 * 4. Aucune déduction depuis un message supprimé (revérification SQL avant insertion).
 */

const SENSITIVE_INTEREST_PATTERNS: readonly RegExp[] = [
  // Santé / médical
  /\b(sant[ée]|maladie|diab[èe]te|cancer|d[ée]pression|anxi[ée]t[ée]|bipolaire|tda[h]?|autisme|m[ée]dicament|traitement|th[ée]rapie|psychiatre|psychologue|chirurgie|grossesse|sympt[ôo]me|allergie|handicap|m[ée]decin|h[ôo]pital|ordonnance|diagnostic|douleur chronique|insomnie)\b/i,
  // Politique
  /\b(politiques?|parti politique|[ée]lections?|votes?|macron|le pen|m[ée]lenchon|rn|lfi|lrem|r[ée]publicains?|socialistes?|[ée]cologistes?|gauche|droite|extr[êe]me|gouvernement|parlement|syndicats?|militants?|manifestations?|gr[èe]ves?)\b/i,
  // Religion / convictions philosophiques sensibles
  /\b(religion|islam|musulman|chr[ée]tien|catholique|protestant|juif|juda[ïi]sme|bouddhis|hindouis|ath[ée]e|agnostique|[ée]glise|mosqu[ée]e|synagogue|pri[èe]re|bible|coran|torah|foi religieuse)\b/i,
  // Orientation sexuelle / vie intime
  /\b(orientation sexuelle|homosexuel|lesbienne|bisexuel|transgenre|lgbt|h[ée]t[ée]rosexuel|sexualit[ée]|vie intime|rencontres amoureuses|tinder|grindr)\b/i,
  // Finances personnelles
  /\b(salaire|revenus|dette|cr[ée]dit immobilier|emprunt|imp[ôo]ts|patrimoine|compte bancaire|iban|carte bancaire|loyer personnel|bourses personnelles|portefeuille boursier personnel|[ée]pargne personnelle|surendettement|rsa|allocations)\b/i,
  // Localisation précise (adresse, code postal, coordonnées GPS)
  /\b(adresse|rue\s+\w+|avenue\s+\w+|boulevard\s+\w+|impasse\s+\w+|appartement|code postal|\d{5}\s+[a-z]|coordonn[ée]es gps|domicile|chez moi [àa])\b/i,
];

export function isSensitiveInterestLabel(label: string): boolean {
  const clean = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!clean) return true;
  return SENSITIVE_INTEREST_PATTERNS.some((pattern) => pattern.test(clean));
}

export function normalizeInterestKey(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 80);
}

export type MayInterestDTO = {
  confidence: number;
  createdAt: string;
  id: string;
  label: string;
  memoryId: string | null;
  negativeFeedbackCount: number;
  origin: "declared" | "inferred" | "manual";
  sourceMessageDate: string | null;
  sourceMessageExcerpt: string | null;
  sourceMessageId: string | null;
  status: "active" | "suppressed";
};

export function serializeMayInterest(row: MayInterest): MayInterestDTO {
  return {
    confidence: Number(row.confidence ?? 1),
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    label: row.label,
    memoryId: row.memoryId ?? null,
    negativeFeedbackCount: row.negativeFeedbackCount ?? 0,
    origin: row.origin as MayInterestDTO["origin"],
    sourceMessageDate: row.sourceMessageDate
      ? row.sourceMessageDate.toISOString()
      : null,
    sourceMessageExcerpt: row.sourceMessageExcerpt ?? null,
    sourceMessageId: row.sourceMessageId ?? null,
    status: row.status as MayInterestDTO["status"],
  };
}

export async function listMayInterests(params: {
  includeSuppressed?: boolean;
  userId: string;
}): Promise<MayInterestDTO[]> {
  const db = await dbReady();
  const rows = await db
    .select()
    .from(mayInterest)
    .where(
      params.includeSuppressed
        ? eq(mayInterest.userId, params.userId)
        : and(
            eq(mayInterest.userId, params.userId),
            eq(mayInterest.status, "active")
          )
    )
    .orderBy(desc(mayInterest.createdAt))
    .limit(150);

  return rows.map(serializeMayInterest);
}

export async function upsertDeclaredOrManualInterest(params: {
  label: string;
  origin: "declared" | "manual";
  tier: CanonicalTier;
  userId: string;
}): Promise<
  | { interest: MayInterestDTO; ok: true }
  | { code: "empty" | "sensitive"; message: string; ok: false }
> {
  const clean = params.label.trim().slice(0, 120);
  const key = normalizeInterestKey(clean);
  if (!clean || !key) {
    return {
      code: "empty",
      message: "Le centre d'intérêt ne peut pas être vide.",
      ok: false,
    };
  }

  const db = await dbReady();
  const now = new Date();

  const [existing] = await db
    .select()
    .from(mayInterest)
    .where(
      and(
        eq(mayInterest.userId, params.userId),
        eq(mayInterest.normalizedKey, key)
      )
    )
    .limit(1);

  if (existing) {
    const [reactivated] = await db
      .update(mayInterest)
      .set({
        confidence: 1,
        label: clean,
        origin: params.origin,
        status: "active",
        suppressedAt: null,
        updatedAt: now,
      })
      .where(eq(mayInterest.id, existing.id))
      .returning();
    return {
      interest: serializeMayInterest(reactivated ?? existing),
      ok: true,
    };
  }

  let memoryId: string | null = null;
  const memResult = await createSharedMemoryFromMay({
    confidence: 1,
    content: `Centre d'intérêt : ${clean}`,
    kind: "interest",
    origin: params.origin,
    tier: params.tier,
    userId: params.userId,
  });
  if (memResult.ok) {
    memoryId = memResult.memory.id;
  }

  const [created] = await db
    .insert(mayInterest)
    .values({
      confidence: 1,
      label: clean,
      memoryId,
      normalizedKey: key,
      origin: params.origin,
      status: "active",
      userId: params.userId,
    })
    .returning();

  await recordMayAuditEvent({
    action: "interest_added",
    detail: { label: clean, origin: params.origin },
    userId: params.userId,
  });

  return { interest: serializeMayInterest(created), ok: true };
}

/**
 * Supprime un intérêt. Pour un intérêt déduit, conserve une tombe
 * `status = 'suppressed'` afin d'interdire sa redéduction depuis la même source
 * ou la même clé normalisée.
 */
export async function deleteOrSuppressMayInterest(params: {
  id: string;
  userId: string;
}): Promise<boolean> {
  const db = await dbReady();
  const [row] = await db
    .select()
    .from(mayInterest)
    .where(
      and(eq(mayInterest.id, params.id), eq(mayInterest.userId, params.userId))
    )
    .limit(1);

  if (!row) return false;

  if (row.memoryId) {
    await db
      .delete(userMemory)
      .where(
        and(
          eq(userMemory.id, row.memoryId),
          eq(userMemory.userId, params.userId)
        )
      )
      .catch(() => {});
  }

  if (row.origin === "inferred") {
    await db
      .update(mayInterest)
      .set({
        memoryId: null,
        status: "suppressed",
        suppressedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(mayInterest.id, row.id));
  } else {
    await db.delete(mayInterest).where(eq(mayInterest.id, row.id));
  }

  await recordMayAuditEvent({
    action: "interest_deleted",
    detail: {
      interestId: row.id,
      origin: row.origin,
      suppressed: row.origin === "inferred",
    },
    userId: params.userId,
  });

  return true;
}

/**
 * Déduction silencieuse post-tour : détecte jusqu'à 2 centres d'intérêt
 * non sensibles dans un message utilisateur récent, en vérifiant que le
 * message existe toujours et qu'aucun intérêt supprimé ne correspond.
 */
export async function inferMayInterestsFromMessage(params: {
  chatId: string;
  messageId: string;
  sessionToken?: string | null;
  text: string;
  tier: CanonicalTier;
  userId: string;
}): Promise<MayInterestDTO[]> {
  const cleanText = params.text.trim();
  if (cleanText.length < 24) return [];

  const db = await dbReady();

  // Sécurité : jamais de déduction depuis un message supprimé
  const [stillExists] = await db
    .select({ createdAt: message.createdAt, id: message.id })
    .from(message)
    .where(
      and(eq(message.id, params.messageId), eq(message.chatId, params.chatId))
    )
    .limit(1);
  if (!stillExists) return [];

  try {
    const mayMainModelId = await getInternalModelId("may_main");
    const result = await generateText({
      abortSignal: AbortSignal.timeout(10_000),
      model: getLanguageModel(mayMainModelId, {
        sessionToken: params.sessionToken,
        userId: params.userId,
      }),
      prompt: `Message utilisateur :\n"""${cleanText.slice(0, 1200)}"""`,
      system: `Extrais 0 à 2 centres d'intérêt durables et non sensibles exprimés dans le message (ex: "astronomie", "cuisine japonaise", "TypeScript", "course à pied").
RÈGLES STRICTES :
- Renvoie UNIQUEMENT un tableau JSON valide de la forme [{"label":"...", "confidence":0.8}].
- N'extrait JAMAIS de sujet lié à : santé, médical, politique, religion, orientation sexuelle, finances personnelles, salaire, localisation précise/adresse, vie intime.
- Si aucun centre d'intérêt clair et durable n'apparaît, renvoie [].`,
    });

    await recordTokenUsage({
      chatId: params.chatId,
      chatMode: "may",
      inputTokens: result.usage?.inputTokens ?? 0,
      model: mayMainModelId,
      outputTokens: result.usage?.outputTokens ?? 0,
      totalTokens: result.usage?.totalTokens ?? 0,
      userId: params.userId,
    }).catch(() => {});

    const jsonMatch = result.text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];

    const parsed = JSON.parse(jsonMatch[0]) as Array<{
      confidence?: unknown;
      label?: unknown;
    }>;
    if (!Array.isArray(parsed) || parsed.length === 0) return [];

    // Re-vérifie que le message n'a pas été supprimé pendant l'appel modèle
    const [stillThere] = await db
      .select({ id: message.id })
      .from(message)
      .where(eq(message.id, params.messageId))
      .limit(1);
    if (!stillThere) return [];

    const added: MayInterestDTO[] = [];
    for (const candidate of parsed.slice(0, 2)) {
      if (typeof candidate?.label !== "string") continue;
      const label = candidate.label.trim().slice(0, 80);
      const confidence =
        typeof candidate.confidence === "number"
          ? Math.min(1, Math.max(0.5, candidate.confidence))
          : 0.75;

      if (!label || isSensitiveInterestLabel(label)) continue;
      const key = normalizeInterestKey(label);
      if (!key) continue;

      // Vérifie si déjà existant OU supprimé (tombe) -> ne jamais redéduire
      const [existing] = await db
        .select()
        .from(mayInterest)
        .where(
          and(
            eq(mayInterest.userId, params.userId),
            eq(mayInterest.normalizedKey, key)
          )
        )
        .limit(1);
      if (existing) continue;

      // Vérifie également si un intérêt issu du même message a déjà été supprimé
      const [suppressedFromSameSource] = await db
        .select({ id: mayInterest.id })
        .from(mayInterest)
        .where(
          and(
            eq(mayInterest.userId, params.userId),
            eq(mayInterest.sourceMessageId, params.messageId),
            eq(mayInterest.status, "suppressed")
          )
        )
        .limit(1);
      if (suppressedFromSameSource) continue;

      const excerpt = cleanText.slice(0, 220);
      let memoryId: string | null = null;
      const memResult = await createSharedMemoryFromMay({
        confidence,
        content: `Centre d'intérêt déduit : ${label}`,
        kind: "interest",
        origin: "inferred",
        sourceExcerpt: excerpt,
        sourceMessageId: params.messageId,
        tier: params.tier,
        userId: params.userId,
      });
      if (memResult.ok) {
        memoryId = memResult.memory.id;
      }

      const [inserted] = await db
        .insert(mayInterest)
        .values({
          confidence,
          label,
          memoryId,
          normalizedKey: key,
          origin: "inferred",
          sourceMessageDate: stillExists.createdAt,
          sourceMessageExcerpt: excerpt,
          sourceMessageId: params.messageId,
          status: "active",
          userId: params.userId,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted) {
        added.push(serializeMayInterest(inserted));
        await recordMayAuditEvent({
          action: "interest_inferred",
          detail: {
            confidence,
            interestId: inserted.id,
            label,
            sourceMessageId: params.messageId,
          },
          userId: params.userId,
        });
      }
    }

    return added;
  } catch {
    return [];
  }
}

/**
 * Une réaction négative répétée de l'utilisateur sur un sujet réduit sa place
 * dans les prochains briefings.
 */
export async function recordNegativeTopicFeedback(params: {
  topicKeywords: string[];
  userId: string;
}): Promise<void> {
  if (params.topicKeywords.length === 0) return;
  const db = await dbReady();
  const normalized = params.topicKeywords
    .map(normalizeInterestKey)
    .filter(Boolean);
  if (normalized.length === 0) return;

  const active = await db
    .select()
    .from(mayInterest)
    .where(
      and(
        eq(mayInterest.userId, params.userId),
        eq(mayInterest.status, "active")
      )
    );

  for (const row of active) {
    if (
      normalized.some(
        (kw) => kw.includes(row.normalizedKey) || row.normalizedKey.includes(kw)
      )
    ) {
      await db
        .update(mayInterest)
        .set({
          negativeFeedbackCount: sql`${mayInterest.negativeFeedbackCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(mayInterest.id, row.id))
        .catch(() => {});
    }
  }
}
