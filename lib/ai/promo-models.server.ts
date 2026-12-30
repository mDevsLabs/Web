import "server-only";

import { asc, eq } from "drizzle-orm";
import type { ChatModel } from "@/lib/ai/models/types";
import {
  getPromoLifecycleStatus,
  isPromoWindowActive,
  PROMO_FOURNISSEUR,
  type PromoAuthMode,
  validatePromoBaseUrl,
} from "@/lib/ai/promo-models-shared";
import {
  type CanonicalTier,
  parseCanonicalTier,
  tierMeetsMinimum,
} from "@/lib/auth/plan";
import { getHttpDb } from "@/lib/db/queries/connection";
import {
  type PromoApiProviderRow,
  type PromoModelRow,
  promoApiProvider,
  promoModel,
} from "@/lib/db/schema/promo-models";
import { decrypt, promoApiProviderSecretContext } from "@/lib/mcp/encryption";

/**
 * Chargement serveur et résolution runtime des modèles promotionnels stockés
 * dans `PromoApiProvider` / `PromoModel`.
 *
 * Cache mémoire court (60 s) sur lecture HTTP serverless (`getHttpDb`) afin de
 * préserver le Fluid CPU tout en gardant un contrôle d'expiration exact au
 * milliseconde près hors cache. Aucun secret fournisseur n'est jamais exposé
 * dans les `ChatModel` publics.
 */

const PROMO_CACHE_TTL_MS = 60_000;

export type JoinedPromoRow = {
  model: PromoModelRow;
  provider: PromoApiProviderRow;
};

let cacheLoadedAt = 0;
let cachedRows: JoinedPromoRow[] | null = null;
let inflightLoad: Promise<JoinedPromoRow[]> | null = null;
let loggedMissingTable = false;

export function invalidatePromoModelsCache(): void {
  cacheLoadedAt = 0;
  cachedRows = null;
}

/**
 * Indique de manière synchrone si un `modelId` figure dans le cache promo
 * actuellement chargé en mémoire (utile au routage synchrone `getLanguageModel`).
 */
export function isKnownCachedPromoModelId(
  modelId: string | null | undefined
): boolean {
  if (typeof modelId !== "string" || !cachedRows?.length) {
    return false;
  }
  const needle = modelId.trim().toLowerCase();
  if (!needle) {
    return false;
  }
  return cachedRows.some((row) => row.model.id.toLowerCase() === needle);
}

function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { cause?: { code?: string }; code?: string };
  const code = candidate.code ?? candidate.cause?.code;
  return code === "42P01" || code === "42703";
}

function hasDatabaseUrl(): boolean {
  return Boolean(
    process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim()
  );
}

export async function loadPromoModelRows(options?: {
  forceRefresh?: boolean;
}): Promise<JoinedPromoRow[]> {
  if (!hasDatabaseUrl()) {
    return [];
  }

  const now = Date.now();
  if (
    !options?.forceRefresh &&
    cachedRows !== null &&
    now - cacheLoadedAt < PROMO_CACHE_TTL_MS
  ) {
    return cachedRows;
  }
  if (!options?.forceRefresh && inflightLoad) {
    return inflightLoad;
  }

  const loadPromise = (async (): Promise<JoinedPromoRow[]> => {
    try {
      const db = getHttpDb();
      const rows = await db
        .select({
          model: promoModel,
          provider: promoApiProvider,
        })
        .from(promoModel)
        .innerJoin(
          promoApiProvider,
          eq(promoModel.providerId, promoApiProvider.id)
        )
        .orderBy(asc(promoModel.expiresAt), asc(promoModel.name));

      cachedRows = rows;
      cacheLoadedAt = Date.now();
      loggedMissingTable = false;
      return rows;
    } catch (error) {
      if (isUndefinedTableError(error)) {
        if (!loggedMissingTable) {
          loggedMissingTable = true;
          console.warn(
            "[promo-models] Tables PromoApiProvider/PromoModel absentes : appliquez la migration 0165_promo_models.sql."
          );
        }
        return [];
      }
      console.error(
        "[promo-models] Lecture des modèles promotionnels impossible :",
        error instanceof Error ? error.message : String(error)
      );
      return cachedRows ?? [];
    } finally {
      inflightLoad = null;
    }
  })();

  if (!options?.forceRefresh) {
    inflightLoad = loadPromise;
  }
  return loadPromise;
}

function normalizeMinTier(raw: string | null | undefined): CanonicalTier {
  return parseCanonicalTier(raw) ?? "free";
}

function sanitizeExtraHeaders(
  raw: Record<string, string> | null | undefined
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    const trimmedKey = key.trim();
    if (
      !trimmedKey ||
      trimmedKey.toLowerCase() === "authorization" ||
      typeof value !== "string"
    ) {
      continue;
    }
    clean[trimmedKey] = value;
  }
  return clean;
}

/**
 * Convertit une ligne `PromoModel` en `ChatModel` public strictement minimisé
 * (aucun secret, aucune Base URL, aucun identifiant amont).
 */
export function mapPromoRowToChatModel(row: JoinedPromoRow): ChatModel {
  const { model, provider } = row;
  const minTier = normalizeMinTier(model.minTier);
  const startsAtIso =
    model.startsAt instanceof Date
      ? model.startsAt.toISOString()
      : new Date(model.startsAt).toISOString();
  const expiresAtIso =
    model.expiresAt instanceof Date
      ? model.expiresAt.toISOString()
      : new Date(model.expiresAt).toISOString();

  const architecture =
    model.architecture && typeof model.architecture === "object"
      ? {
          input_modalities: Array.isArray(model.architecture.input_modalities)
            ? model.architecture.input_modalities
            : ["text"],
          modality:
            typeof model.architecture.modality === "string" &&
            model.architecture.modality.trim()
              ? model.architecture.modality.trim()
              : "text->text",
          output_modalities: Array.isArray(model.architecture.output_modalities)
            ? model.architecture.output_modalities
            : ["text"],
        }
      : {
          input_modalities: ["text"],
          modality: "text->text",
          output_modalities: ["text"],
        };

  const supportedParameters = Array.isArray(model.supportedParameters)
    ? model.supportedParameters.filter(
        (param): param is string => typeof param === "string" && Boolean(param)
      )
    : ["temperature", "top_p", "max_tokens", "stream", "stop"];

  return {
    architecture,
    description:
      model.description.trim() ||
      `Modèle temporaire ${model.name} (${provider.name}).`,
    fournisseur: PROMO_FOURNISSEUR,
    id: model.id,
    isFree: minTier === "free",
    maxContext: model.maxContext > 0 ? model.maxContext : 128_000,
    maxOutput: model.maxOutput > 0 ? model.maxOutput : 16_384,
    name: model.name,
    promo: {
      badgeLabel: model.badgeLabel.trim() || "Promo",
      expiresAt: expiresAtIso,
      minTier,
      startsAt: startsAtIso,
    },
    provider:
      model.labProvider.trim() ||
      provider.defaultProviderLabel?.trim() ||
      provider.slug,
    reasoning: model.reasoning ?? null,
    supported_parameters: supportedParameters,
  };
}

/**
 * Retourne les modèles promotionnels candidats pour le catalogue mis en cache
 * (fournisseur actif, modèle actif et non encore expiré).
 *
 * Les modèles planifiés (`startsAt > now`) mais non expirés sont conservés
 * dans le catalogue mis en cache afin de devenir visibles automatiquement dès
 * `startsAt` sans attendre l'invalidation du cache ; le filtrage exact
 * `isPromoWindowActive` est toujours appliqué hors cache par
 * `filterChatModelsByAccess`.
 */
export async function getPromoCatalogCandidates(
  nowMs: number = Date.now()
): Promise<ChatModel[]> {
  const rows = await loadPromoModelRows();
  const candidates: ChatModel[] = [];

  for (const row of rows) {
    if (!row.provider.isActive || !row.model.isActive) {
      continue;
    }
    const endMs =
      row.model.expiresAt instanceof Date
        ? row.model.expiresAt.getTime()
        : Date.parse(String(row.model.expiresAt));
    if (!Number.isFinite(endMs) || endMs <= nowMs) {
      continue;
    }
    candidates.push(mapPromoRowToChatModel(row));
  }

  return candidates;
}

export type PromoRuntimeConfig = {
  apiKey: string | null;
  authMode: PromoAuthMode;
  baseUrl: string;
  expiresAt: string;
  extraHeaders: Record<string, string>;
  minTier: CanonicalTier;
  modelId: string;
  name: string;
  providerId: string;
  providerSlug: string;
  startsAt: string;
  upstreamModelId: string;
};

export type PromoRuntimeResolution =
  | {
      runtime: PromoRuntimeConfig;
      status: "active";
    }
  | {
      expiresAt: string;
      minTier: CanonicalTier;
      name: string;
      startsAt: string;
      status: "expired" | "inactive" | "provider_inactive" | "scheduled";
    }
  | {
      status: "not_found";
    };

function resolveProviderApiKey(provider: PromoApiProviderRow): string | null {
  const mode = provider.authMode as PromoAuthMode;
  if (mode === "none") {
    return null;
  }
  if (mode === "env") {
    const envName = provider.apiKeyEnvVar?.trim() ?? "";
    if (!envName) {
      throw new Error(
        "Configuration d'authentification incomplète pour ce fournisseur promotionnel."
      );
    }
    const envVal = process.env[envName]?.trim() ?? "";
    if (!envVal) {
      console.error(
        `[promo-models] Variable d'environnement manquante pour le fournisseur « ${provider.slug} » : ${envName}`
      );
      throw new Error(
        "Ce modèle promotionnel est temporairement indisponible (clé fournisseur non configurée)."
      );
    }
    return envVal;
  }

  const encrypted = provider.apiKeyEncrypted?.trim() ?? "";
  if (!encrypted) {
    throw new Error(
      "Ce modèle promotionnel est temporairement indisponible (clé chiffrée absente)."
    );
  }
  const decrypted = decrypt(
    encrypted,
    promoApiProviderSecretContext({ providerId: provider.id })
  );
  if (!decrypted) {
    console.error(
      `[promo-models] Déchiffrement impossible pour le fournisseur « ${provider.slug} » (vérifiez MCP_ENCRYPTION_KEY).`
    );
    throw new Error(
      "Ce modèle promotionnel est temporairement indisponible (coffre de secrets non configuré ou clé illisible)."
    );
  }
  return decrypted;
}

/**
 * Résout l'état et la configuration runtime complète d'un modèle promotionnel.
 * Contrôle strictement `provider.isActive`, `model.isActive` et
 * `startsAt <= now < expiresAt` en temps réel.
 */
export async function resolvePromoModelRuntime(
  modelId: string,
  nowMs: number = Date.now(),
  options?: { forceRefresh?: boolean }
): Promise<PromoRuntimeResolution> {
  const needle = modelId.trim().toLowerCase();
  if (!needle) {
    return { status: "not_found" };
  }

  const rows = await loadPromoModelRows({
    forceRefresh: options?.forceRefresh,
  });
  const match = rows.find((row) => row.model.id.toLowerCase() === needle);
  if (!match) {
    return { status: "not_found" };
  }

  const { model, provider } = match;
  const minTier = normalizeMinTier(model.minTier);
  const startsAt =
    model.startsAt instanceof Date
      ? model.startsAt.toISOString()
      : new Date(model.startsAt).toISOString();
  const expiresAt =
    model.expiresAt instanceof Date
      ? model.expiresAt.toISOString()
      : new Date(model.expiresAt).toISOString();

  if (!provider.isActive) {
    return {
      expiresAt,
      minTier,
      name: model.name,
      startsAt,
      status: "provider_inactive",
    };
  }

  const lifecycle = getPromoLifecycleStatus(
    { expiresAt, startsAt },
    model.isActive,
    nowMs
  );
  if (lifecycle !== "active") {
    return {
      expiresAt,
      minTier,
      name: model.name,
      startsAt,
      status: lifecycle,
    };
  }

  const baseUrl = validatePromoBaseUrl(provider.baseUrl);
  const apiKey = resolveProviderApiKey(provider);

  return {
    runtime: {
      apiKey,
      authMode: provider.authMode as PromoAuthMode,
      baseUrl,
      expiresAt,
      extraHeaders: sanitizeExtraHeaders(provider.extraHeaders),
      minTier,
      modelId: model.id,
      name: model.name,
      providerId: provider.id,
      providerSlug: provider.slug,
      startsAt,
      upstreamModelId: model.upstreamModelId,
    },
    status: "active",
  };
}

const TIER_LABELS_FR: Record<CanonicalTier, string> = {
  free: "Free",
  max: "Max",
  plus: "Plus",
  pro: "Pro",
};

/**
 * Construit un message d'erreur explicite en français lorsqu'un modèle
 * promotionnel est indisponible (expiré, planifié, désactivé ou forfait
 * insuffisant). Retourne `null` si le modèle est bien accessible.
 */
export function getPromoAccessErrorMessage(
  resolution: PromoRuntimeResolution,
  userTier?: string | null
): string | null {
  if (resolution.status === "not_found") {
    return null;
  }
  if (resolution.status !== "active") {
    if (resolution.status === "expired") {
      return `Le modèle promotionnel « ${resolution.name} » a expiré et n'est plus disponible. Veuillez choisir un autre modèle.`;
    }
    if (resolution.status === "scheduled") {
      return `Le modèle promotionnel « ${resolution.name} » n'est pas encore disponible.`;
    }
    return `Le modèle promotionnel « ${resolution.name} » est actuellement désactivé.`;
  }
  if (!isPromoWindowActive(resolution.runtime)) {
    return `Le modèle promotionnel « ${resolution.runtime.name} » a expiré et n'est plus disponible.`;
  }
  if (
    userTier !== undefined &&
    !tierMeetsMinimum(userTier, resolution.runtime.minTier)
  ) {
    const requiredLabel = TIER_LABELS_FR[resolution.runtime.minTier];
    return `Le modèle promotionnel « ${resolution.runtime.name} » est réservé au forfait mAI ${requiredLabel} ou supérieur.`;
  }
  return null;
}
