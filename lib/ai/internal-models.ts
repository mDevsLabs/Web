import "server-only";

import { asc, eq } from "drizzle-orm";
import {
  INTERNAL_MODEL_DEFINITIONS,
  INTERNAL_MODEL_KEYS,
  type InternalModelKey,
} from "@/lib/ai/internal-models-keys";
import { dbReady } from "@/lib/db/queries/connection";
import {
  type InternalModelConfigRow,
  internalModelConfig,
} from "@/lib/db/schema";

/**
 * Lecture et mise à jour des modèles internes masqués configurés en base
 * (`InternalModelConfig`).
 *
 * Cache mémoire court (60 s) côté serveur pour éviter de solliciter Neon à
 * chaque requête IA, avec repli technique silencieux vers la constante définie
 * dans `internal-models-keys.ts` si la ligne est absente, nulle ou illisible.
 */

const CACHE_TTL_MS = 60_000;

let cacheLoadedAt = 0;
let cachedMap: Partial<Record<InternalModelKey, string | null>> | null = null;
let inflightLoad: Promise<
  Partial<Record<InternalModelKey, string | null>>
> | null = null;

export function invalidateInternalModelsCache(): void {
  cacheLoadedAt = 0;
  cachedMap = null;
}

async function loadInternalModelMap(): Promise<
  Partial<Record<InternalModelKey, string | null>>
> {
  const now = Date.now();
  if (cachedMap && now - cacheLoadedAt < CACHE_TTL_MS) {
    return cachedMap;
  }
  if (inflightLoad) {
    return inflightLoad;
  }

  inflightLoad = (async () => {
    try {
      const db = await dbReady();
      const rows = await db
        .select({
          key: internalModelConfig.key,
          openrouterModelId: internalModelConfig.openrouterModelId,
        })
        .from(internalModelConfig);

      const next: Partial<Record<InternalModelKey, string | null>> = {};
      for (const row of rows) {
        if ((INTERNAL_MODEL_KEYS as readonly string[]).includes(row.key)) {
          next[row.key as InternalModelKey] =
            row.openrouterModelId?.trim() || null;
        }
      }
      cachedMap = next;
      cacheLoadedAt = Date.now();
      return next;
    } catch {
      // Repli silencieux : ne jamais bloquer le runtime si la table n'est pas
      // encore migrée ou momentanément inaccessible.
      return cachedMap ?? {};
    } finally {
      inflightLoad = null;
    }
  })();

  return inflightLoad;
}

/**
 * Retourne l'identifiant de modèle effectif pour un rôle interne caché.
 * Si la base n'est pas encore renseignée, renvoie silencieusement la valeur
 * de repli définie dans `INTERNAL_MODEL_DEFINITIONS`.
 */
export async function getInternalModelId(
  key: InternalModelKey
): Promise<string> {
  const map = await loadInternalModelMap();
  const configured = map[key]?.trim();
  if (configured) {
    return configured;
  }
  const envFallback =
    key === "may_main"
      ? process.env.MAY_INTERNAL_MODEL_ID?.trim()
      : key === "may_fast"
        ? process.env.MAY_FAST_MODEL_ID?.trim()
        : undefined;
  return envFallback || INTERNAL_MODEL_DEFINITIONS[key].fallbackModelId;
}

/**
 * Indique l'ID réellement configuré en base pour un rôle (ou `null` si repli).
 */
export async function getConfiguredInternalModelId(
  key: InternalModelKey
): Promise<string | null> {
  const map = await loadInternalModelMap();
  return map[key]?.trim() || null;
}

export async function listInternalModelConfigs(): Promise<
  InternalModelConfigRow[]
> {
  const db = await dbReady();
  return db
    .select()
    .from(internalModelConfig)
    .orderBy(asc(internalModelConfig.key));
}

export async function setInternalModelConfig(params: {
  key: InternalModelKey;
  openrouterModelId: string | null;
  updatedBy?: string;
}): Promise<InternalModelConfigRow> {
  const def = INTERNAL_MODEL_DEFINITIONS[params.key];
  const cleanId = params.openrouterModelId?.trim() || null;
  const db = await dbReady();
  const [existing] = await db
    .select()
    .from(internalModelConfig)
    .where(eq(internalModelConfig.key, params.key))
    .limit(1);

  let row: InternalModelConfigRow;
  if (existing) {
    const [updated] = await db
      .update(internalModelConfig)
      .set({
        openrouterModelId: cleanId,
        updatedAt: new Date(),
        updatedBy: params.updatedBy ?? "admin",
      })
      .where(eq(internalModelConfig.key, params.key))
      .returning();
    row = updated;
  } else {
    const [inserted] = await db
      .insert(internalModelConfig)
      .values({
        description: def.description,
        key: params.key,
        label: def.label,
        openrouterModelId: cleanId,
        updatedAt: new Date(),
        updatedBy: params.updatedBy ?? "admin",
      })
      .returning();
    row = inserted;
  }

  invalidateInternalModelsCache();
  return row;
}
