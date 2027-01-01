import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import {
  INSTABOX_FOURNISSEUR,
  isInstaboxFamilyModelId,
  isInstaboxFreeModelId,
  isInstaboxModelAccessAllowed,
} from "@/lib/ai/instabox-access";
import {
  registerInstaboxModelIds,
  resolveLiveInstaboxChatModels,
} from "@/lib/ai/instabox-models";
import {
  effectiveModel,
  getModelCatalog,
  isFreeModelId,
  isHiddenBackingModelId,
  isPublicChatModel,
  preferFreeVariantsOnly,
  type SqlClient,
  type StoredModel,
} from "@/lib/ai/openrouter-models";
import { getPromoCatalogCandidates } from "@/lib/ai/promo-models.server";
import {
  isPromoWindowActive,
  PROMO_FOURNISSEUR,
} from "@/lib/ai/promo-models-shared";
import { legacyIdentityMatchEnabled } from "@/lib/auth/legacy-identity";
import { isPaidTier, tierMeetsMinimum } from "@/lib/auth/plan";
import { getMaiUser } from "@/lib/auth/session";
import { getHttpSql } from "@/lib/db/queries/connection";
import {
  type ChatModel,
  FALLBACK_MODELS,
  formatModelName,
  isBatchModelId,
  normalizeModelDisplayName,
} from "./models";
import { MAI_BACKING_MODELS } from "./providers";

function isFreeMaiCloudModelId(modelId: string): boolean {
  const normalized = modelId
    .toLowerCase()
    .trim()
    .replace(/^mdevslabs\//, "");
  return (
    normalized === "mai-2" ||
    normalized === "mai-2-mini" ||
    normalized === "mai-2.5-omni" ||
    normalized === "mai-3-omni" ||
    normalized === "mai-3-omni-oss"
  );
}

function mapStoredModelToChatModel(stored: StoredModel): ChatModel {
  const eff = effectiveModel(stored);
  const fallbackFmt = formatModelName(eff.id);
  const displayName = normalizeModelDisplayName(eff.id, eff.name);
  const explicitIsFree =
    typeof stored.overrides?.isFree === "boolean"
      ? stored.overrides.isFree
      : undefined;
  const isInstabox =
    eff.fournisseur === INSTABOX_FOURNISSEUR || isInstaboxFamilyModelId(eff.id);
  const isFree =
    explicitIsFree ??
    (isInstabox
      ? isInstaboxFreeModelId(eff.id)
      : isFreeModelId(eff.id) ||
        isFreeMaiCloudModelId(eff.id) ||
        fallbackFmt.isFree);

  return {
    architecture: eff.architecture,
    description: eff.description || `Modèle ${eff.owned_by || eff.provider}`,
    fournisseur: eff.fournisseur,
    id: eff.id,
    isFree,
    maxContext: eff.maxContext || 128_000,
    ...(typeof eff.maxOutput === "number" && eff.maxOutput > 0
      ? { maxOutput: eff.maxOutput }
      : {}),
    name: displayName || fallbackFmt.name,
    provider: eff.provider || fallbackFmt.provider,
    reasoning: (eff.reasoning as ChatModel["reasoning"]) ?? null,
    supported_parameters: eff.supported_parameters,
  };
}

function buildSovereignModels(byId: Map<string, StoredModel>): ChatModel[] {
  const sovereignTemplates = FALLBACK_MODELS.filter(
    (model) =>
      model.provider === "mdevslabs" &&
      model.fournisseur !== INSTABOX_FOURNISSEUR
  );

  return sovereignTemplates.map((template) => {
    const directRow = byId.get(template.id);
    if (directRow && isPublicChatModel(directRow)) {
      const mapped = mapStoredModelToChatModel(directRow);
      return {
        ...mapped,
        isFree: template.isFree ?? mapped.isFree,
        provider: "mdevslabs",
      };
    }

    const backendId = MAI_BACKING_MODELS[template.id.toLowerCase()];
    const backendRow = backendId ? byId.get(backendId) : undefined;
    if (backendRow && isPublicChatModel(backendRow)) {
      const eff = effectiveModel(backendRow);
      return {
        ...template,
        maxContext: eff.maxContext || template.maxContext,
        maxOutput: eff.maxOutput || template.maxOutput,
        reasoning: template.reasoning?.supported_efforts?.length
          ? template.reasoning
          : ((eff.reasoning as ChatModel["reasoning"]) ?? template.reasoning),
        supported_parameters:
          Array.isArray(eff.supported_parameters) &&
          eff.supported_parameters.length > 0
            ? eff.supported_parameters
            : template.supported_parameters,
      };
    }

    return template;
  });
}

export function filterChatModelsByAccess(
  models: readonly ChatModel[],
  tierOrPaid: string | boolean | null | undefined,
  nowMs: number = Date.now()
): ChatModel[] {
  const tier =
    typeof tierOrPaid === "boolean"
      ? tierOrPaid
        ? "plus"
        : "free"
      : (tierOrPaid ?? "free");
  const paid = isPaidTier(tier);
  const filtered = models.filter((model) => {
    if (isBatchModelId(model.id)) {
      return false;
    }
    if (model.fournisseur === PROMO_FOURNISSEUR || model.promo) {
      if (!model.promo || !isPromoWindowActive(model.promo, nowMs)) {
        return false;
      }
      return tierMeetsMinimum(tier, model.promo.minTier);
    }
    if (
      !isInstaboxModelAccessAllowed({
        fournisseur: model.fournisseur,
        isFreeOverride: model.isFree,
        modelId: model.id,
        tier,
      })
    ) {
      return false;
    }
    return (
      paid ||
      Boolean(model.isFree) ||
      isFreeModelId(model.id) ||
      isFreeMaiCloudModelId(model.id)
    );
  });
  return filtered.length > 0
    ? filtered
    : FALLBACK_MODELS.filter(
        (m) => paid || Boolean(m.isFree) || isFreeMaiCloudModelId(m.id)
      );
}

async function loadPublicChatCatalogFromNeon(): Promise<ChatModel[] | null> {
  if (!(process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim())) {
    return null;
  }

  try {
    const sql = getHttpSql() as unknown as SqlClient;
    const [catalog, promoModels] = await Promise.all([
      getModelCatalog(sql),
      getPromoCatalogCandidates().catch(() => []),
    ]);

    const storedInstaboxIds = catalog.models
      .filter((model) => model.fournisseur === INSTABOX_FOURNISSEUR)
      .map((model) => model.id);
    if (storedInstaboxIds.length > 0) {
      registerInstaboxModelIds(storedInstaboxIds);
    }

    const enrichedLiveInstabox = await resolveLiveInstaboxChatModels({
      byId: catalog.byId,
    }).catch(() => null);

    const dbChatModels = catalog.models
      .filter((model) => {
        if (!isPublicChatModel(model) || isBatchModelId(model.id)) {
          return false;
        }
        // Si le catalogue live Instabox a répondu, il fait autorité sur la
        // présence des modèles `mai-api` (un modèle supprimé disparaît et un
        // nouveau modèle apparaît sans attendre de cron).
        if (
          enrichedLiveInstabox &&
          (model.fournisseur === INSTABOX_FOURNISSEUR ||
            isInstaboxFamilyModelId(model.id))
        ) {
          return false;
        }
        return true;
      })
      .map(mapStoredModelToChatModel);

    const sovereignModels = buildSovereignModels(catalog.byId);

    const seen = new Set<string>();
    const seenLower = new Set<string>();
    const combined: ChatModel[] = [];

    for (const model of [
      ...sovereignModels,
      ...(enrichedLiveInstabox ?? []),
      ...dbChatModels,
    ]) {
      if (
        !model.id ||
        isBatchModelId(model.id) ||
        isHiddenBackingModelId(model.id) ||
        seen.has(model.id)
      ) {
        continue;
      }
      seen.add(model.id);
      seenLower.add(model.id.toLowerCase());
      combined.push(model);
    }

    // Les modèles promotionnels coexistent sans jamais écraser un ID OpenRouter
    // ou souverain déjà présent dans le catalogue.
    for (const model of promoModels) {
      if (
        !model.id ||
        isBatchModelId(model.id) ||
        isHiddenBackingModelId(model.id) ||
        seen.has(model.id) ||
        seenLower.has(model.id.toLowerCase())
      ) {
        continue;
      }
      seen.add(model.id);
      seenLower.add(model.id.toLowerCase());
      combined.push(model);
    }

    const deduped = preferFreeVariantsOnly(combined);
    return deduped.length > 0 ? deduped : null;
  } catch {
    return null;
  }
}

/**
 * Catalogue public des modèles chat mis en cache multi-instances via Next
 * `"use cache"` (profil `hours`, étiquette `models`). Le filtrage par forfait
 * utilisateur est appliqué séparément hors du cache.
 */
export async function getCachedChatCatalog(): Promise<ChatModel[] | null> {
  "use cache";
  if (!process.env.VITEST) {
    cacheLife("hours");
    cacheTag("models");
  }
  return loadPublicChatCatalogFromNeon();
}

export async function buildCatalogModelsFromStored(
  storedModels: StoredModel[],
  tier?: string | null
): Promise<ChatModel[]> {
  const byId = new Map(storedModels.map((m) => [m.id, m]));
  const dbChatModels = storedModels
    .filter((model) => isPublicChatModel(model) && !isBatchModelId(model.id))
    .map(mapStoredModelToChatModel);
  const sovereignModels = buildSovereignModels(byId);

  const seen = new Set<string>();
  const combined: ChatModel[] = [];
  for (const model of [...sovereignModels, ...dbChatModels]) {
    if (
      !model.id ||
      isBatchModelId(model.id) ||
      isHiddenBackingModelId(model.id) ||
      seen.has(model.id)
    ) {
      continue;
    }
    seen.add(model.id);
    combined.push(model);
  }

  const deduped = preferFreeVariantsOnly(combined);
  return filterChatModelsByAccess(
    deduped.length > 0 ? deduped : FALLBACK_MODELS,
    tier ?? "free"
  );
}

export async function fetchUserModels(
  userOverride?: { tier?: string | null } | null
): Promise<ChatModel[]> {
  try {
    const [neonCatalog, user] = await Promise.all([
      getCachedChatCatalog(),
      userOverride === undefined
        ? getMaiUser().catch(() => null)
        : Promise.resolve(userOverride),
    ]);

    if (neonCatalog) {
      return filterChatModelsByAccess(neonCatalog, user?.tier ?? "free");
    }

    if (user) {
      return filterChatModelsByAccess(FALLBACK_MODELS, user.tier ?? "free");
    }

    return FALLBACK_MODELS;
  } catch (err) {
    console.error("Erreur fetchUserModels:", err);
    return FALLBACK_MODELS;
  }
}

/**
 * Catalogue pour un tick sans cookie (planification, exécution différée) :
 * résout directement le forfait du compte depuis la table `users` sur Neon.
 */
export async function fetchModelsForUser(params: {
  apiKey: string | null;
  userId: string;
}): Promise<ChatModel[]> {
  try {
    const neonCatalog = await getCachedChatCatalog();

    let tier: string | null = null;
    if (params.userId?.trim()) {
      const sql = getHttpSql() as unknown as SqlClient;
      const legacy = legacyIdentityMatchEnabled();
      const rows = await (legacy
        ? sql`
              SELECT tier FROM users
              WHERE id::text = ${params.userId}::text
                 OR (email IS NOT NULL AND LOWER(email) = LOWER(${params.userId}::text))
                 OR (username IS NOT NULL AND LOWER(username) = LOWER(${params.userId}::text))
              ORDER BY (id::text = ${params.userId}::text) DESC, id
              LIMIT 1`
        : sql`
              SELECT tier FROM users
              WHERE id::text = ${params.userId}::text
              LIMIT 1`
      ).catch(() => []);
      tier = typeof rows[0]?.tier === "string" ? rows[0].tier : null;
    }

    return filterChatModelsByAccess(
      neonCatalog ?? FALLBACK_MODELS,
      tier ?? "free"
    );
  } catch (err) {
    console.error("Erreur fetchModelsForUser:", err);
    return filterChatModelsByAccess(FALLBACK_MODELS, "free");
  }
}
