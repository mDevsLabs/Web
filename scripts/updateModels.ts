import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  applyModelConflictWrites,
  detectOpenRouterModelType,
  findModelConflicts,
  hasTextOnlyOutput,
  invalidateModelCatalog,
  isExcludedOpenRouterSyncModelId,
  type ModelConflictResolver,
  preferFreeVariantsOnly,
  resolveModelConflicts,
  type SqlClient,
  type StoredSyncModel,
} from "../lib/ai/openrouter-models.ts";

import {
  FALLBACK_COMET_IMAGE_MODELS,
  fetchCometImageModels,
} from "./update-models/comet-image-models.ts";
import { fetchInstaboxSyncModels } from "./update-models/instabox-models.ts";
import {
  readEnv as env,
  type JsonObject,
  asJsonObject as object,
} from "./update-models/shared.ts";

export {
  FALLBACK_COMET_IMAGE_MODELS,
  fetchCometImageModels,
  fetchInstaboxSyncModels,
};

async function connectDatabase(url: string) {
  const { neon } = await import("@neondatabase/serverless");
  return neon(url);
}

function positiveInteger(value: unknown, fallback: number): number {
  return Number.isSafeInteger(value) &&
    Number(value) > 0 &&
    Number(value) <= 2_147_483_647
    ? Number(value)
    : fallback;
}

export function normalizeOpenRouterModels(
  data: unknown,
  options: { allowSpeech?: boolean } = {}
): Array<JsonObject & { id: string }> {
  if (!Array.isArray(data) || !data.length) {
    throw new Error("OpenRouter a renvoyé un catalogue vide ou invalide.");
  }
  const allowSpeech = options.allowSpeech ?? true;
  const ids = new Set<string>();
  const models = data
    .filter((value) => {
      const m = object(value);
      const id = m.id;
      if (typeof id === "string" && isExcludedOpenRouterSyncModelId(id)) {
        return false;
      }
      const detectedType = detectOpenRouterModelType(m);
      if (detectedType === "audio") {
        return allowSpeech;
      }
      // Exclure tout modèle OpenRouter non-TTS dont la sortie ne consiste pas
      // exclusivement en du texte (ex. `google/lyria-4` en `text+audio`,
      // modèles générant des images ou de la vidéo en plus du texte).
      return detectedType === "chat" && hasTextOnlyOutput(m);
    })
    .map((value) => {
      const m = object(value);
      const rawId = m.id;
      if (
        typeof rawId !== "string" ||
        !rawId ||
        rawId !== rawId.trim() ||
        ids.has(rawId) ||
        !rawId.includes("/")
      ) {
        throw new Error(
          "Le catalogue contient un identifiant invalide ou dupliqué."
        );
      }
      ids.add(rawId);
      if (
        m.supported_parameters !== null &&
        m.supported_parameters !== undefined &&
        (!Array.isArray(m.supported_parameters) ||
          m.supported_parameters.some(
            (p: unknown) => typeof p !== "string" || !p
          ))
      ) {
        throw new Error(`supported_parameters invalide pour ${rawId}`);
      }
      const name = typeof m.name === "string" && m.name ? m.name : rawId;
      const providerPrefix = name.match(/^\s*([^:]+?)\s*:\s*(.+?)\s*$/);
      const displayName =
        providerPrefix &&
        providerPrefix[1].replace(/[-_\s]/g, "").toLowerCase() ===
          rawId
            .split("/")[0]
            .replace(/[-_\s]/g, "")
            .toLowerCase()
          ? providerPrefix[2].trim()
          : name;

      const labo = rawId.split("/")[0] || "inconnu";
      const modelType = detectOpenRouterModelType(m);
      const topProvider = object(m.top_provider);
      const supportedParams = Array.isArray(m.supported_parameters)
        ? m.supported_parameters.filter(
            (p: unknown): p is string => typeof p === "string"
          )
        : [];

      return {
        architecture: object(m.architecture),
        context_length: positiveInteger(m.context_length, 128_000),
        created:
          typeof m.created === "number" &&
          Number.isSafeInteger(m.created) &&
          m.created >= 0
            ? m.created
            : 0,
        description: typeof m.description === "string" ? m.description : "",
        fournisseur: "openrouter",
        id: rawId,
        max_output_tokens: positiveInteger(
          topProvider.max_completion_tokens,
          4096
        ),
        name: displayName,
        pricing: object(m.pricing),
        provider: labo,
        reasoning:
          m.reasoning && typeof m.reasoning === "object" ? m.reasoning : null,
        supported_parameters: [...new Set<string>(supportedParams)],
        type: modelType,
        upstream: m,
      };
    });
  return preferFreeVariantsOnly(models as Array<JsonObject & { id: string }>);
}

export interface SyncOptions {
  apiKey?: string;
  cometApiKey?: string;
  fetcher?: typeof fetch;
  instaboxBaseUrl?: string;
  maiApiKey?: string;
  // Fourni par la CLI admin : chaque conflit est arbitré. Absent (cron
  // automatique), la version de la base de données est conservée sans interaction.
  resolveConflict?: ModelConflictResolver;
  signal?: AbortSignal;
}

export async function updateModels(sql?: SqlClient, options: SyncOptions = {}) {
  const startedMs = Date.now();
  const databaseUrl = sql
    ? undefined
    : env("DATABASE_URL") || env("POSTGRES_URL");
  if (!sql && !databaseUrl) {
    throw new Error("DATABASE_URL (ou POSTGRES_URL) est requis.");
  }
  if (!sql) {
    console.log("[updateModels] Connexion à la base de données PostgreSQL...");
  }
  const db: SqlClient = sql ?? (await connectDatabase(databaseUrl!));
  const startedAt = new Date().toISOString();
  const apiKey = options.apiKey ?? env("OPENROUTER_API_KEY");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(30_000)])
    : AbortSignal.timeout(30_000);

  // 1. Récupération & normalisation OpenRouter (Chat & API Speech pour l'audio)
  console.log(
    "[updateModels] 1/4 Récupération du catalogue OpenRouter (chat & speech)..."
  );
  const [chatResponse, speechResponse] = await Promise.all([
    (options.fetcher ?? fetch)("https://openrouter.ai/api/v1/models", {
      headers,
      signal,
    }),
    (options.fetcher ?? fetch)(
      "https://openrouter.ai/api/v1/models?output_modalities=speech",
      { headers, signal }
    ),
  ]);
  if (!chatResponse.ok)
    throw new Error(`OpenRouter : HTTP ${chatResponse.status}`);
  if (!speechResponse.ok)
    throw new Error(`OpenRouter Speech : HTTP ${speechResponse.status}`);

  const chatJson = object(await chatResponse.json());
  const speechJson = object(await speechResponse.json());

  const chatList = Array.isArray(chatJson.data) ? chatJson.data : [];
  const speechList = Array.isArray(speechJson.data) ? speechJson.data : [];

  const chatModelsNormalized = chatList.length
    ? normalizeOpenRouterModels(chatList, { allowSpeech: false })
    : [];
  const speechModelsNormalized = speechList.length
    ? normalizeOpenRouterModels(speechList, { allowSpeech: true }).filter(
        (m) => m.type === "audio"
      )
    : [];

  const openrouterById = new Map<string, JsonObject & { id: string }>();
  for (const model of chatModelsNormalized) {
    openrouterById.set(model.id, model);
  }
  for (const model of speechModelsNormalized) {
    // Les modèles de l'API speech priment pour garantir la modalité speech/audio.
    openrouterById.set(model.id, model);
  }
  const openrouterModels = Array.from(openrouterById.values());
  if (!openrouterModels.length) {
    throw new Error(
      "OpenRouter n'a renvoyé aucun modèle texte ou speech valide."
    );
  }
  console.log(
    `[updateModels] OpenRouter : ${chatList.length} chat brut(s), ${speechList.length} speech brut(s) -> ${openrouterModels.length} modèle(s) normalisé(s) (sorties non-texte exclues).`
  );

  // 2. Récupération & normalisation CometAPI (Images)
  console.log(
    "[updateModels] 2/4 Récupération du catalogue images CometAPI..."
  );
  const cometModels = await fetchCometImageModels(
    options.cometApiKey,
    options.fetcher ?? fetch,
    signal
  );

  // 3. Récupération & normalisation Instabox (modèles mAI cloud / Ollama)
  const shouldFetchInstabox =
    Boolean(options.maiApiKey?.trim()) ||
    (!env("VITEST") && Boolean(env("MAI_API_KEY")?.trim()));
  if (shouldFetchInstabox) {
    console.log(
      "[updateModels] 3/4 Récupération des modèles Instabox (mAI cloud)..."
    );
  } else {
    console.log(
      "[updateModels] 3/4 Instabox ignoré (MAI_API_KEY absente ou environnement de test)."
    );
  }
  const instaboxModels = shouldFetchInstabox
    ? await fetchInstaboxSyncModels(
        options.maiApiKey,
        options.fetcher ?? fetch,
        signal,
        options.instaboxBaseUrl
      )
    : [];
  if (shouldFetchInstabox) {
    console.log(
      `[updateModels] Instabox : ${instaboxModels.length} modèle(s) normalisé(s).`
    );
  }

  // 4. Fusion des catalogues (Chat, Audio, Image)
  const combinedModels = [
    ...openrouterModels,
    ...cometModels,
    ...instaboxModels,
  ] as Array<JsonObject & { id: string }>;
  console.log(
    `[updateModels] 4/4 Fusion de ${combinedModels.length} modèle(s) et vérification des conflits en base...`
  );

  const stored = combinedModels.length ? await loadStoredSyncModels(db) : [];
  const conflicts = findModelConflicts(combinedModels, stored);
  if (conflicts.length) {
    console.log(
      `[updateModels] ${conflicts.length} conflit(s) détecté(s) avec la base (${stored.length} modèle(s) existant(s)), arbitrage en cours...`
    );
  }
  const resolutions = await resolveModelConflicts(
    conflicts,
    options.resolveConflict
  );

  const deletedIds = new Set(
    resolutions.filter((r) => r.choice === "delete").map((r) => r.conflict.id)
  );

  const modelsToPersist = deletedIds.size
    ? combinedModels.filter((m) => !deletedIds.has(m.id))
    : combinedModels;

  console.log(
    `[updateModels] Persistance de ${modelsToPersist.length} modèle(s) via sync_openrouter_models...`
  );
  const result = modelsToPersist.length
    ? await persistModels(db, modelsToPersist, startedAt)
    : { retired: 0, skipped: true, upserted: 0 };

  if (!result.skipped && result.upserted === 0) {
    throw new Error(
      "La synchronisation des modèles n'a mis à jour aucune entrée (upserted = 0)."
    );
  }

  if (result.skipped) {
    console.log(
      "[updateModels] Synchronisation ignorée par la base (une exécution plus récente existe déjà)."
    );
  } else {
    await applyModelConflictWrites(db, resolutions);
  }

  if (deletedIds.size) {
    console.log(
      `[updateModels] Suppression de ${deletedIds.size} modèle(s) arbitré(s) en suppression...`
    );
    for (const id of deletedIds) {
      await db`DELETE FROM openrouter_models WHERE id = ${id}`;
    }
  }

  await db`DELETE FROM openrouter_models WHERE POSITION(':batch' IN LOWER(id)) > 0`;
  await db`
    UPDATE openrouter_models
    SET "isActive" = FALSE, is_available = FALSE, updated_at = now()
    WHERE fournisseur = 'openrouter'
      AND COALESCE(type, 'chat') = 'chat'
      AND (
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(COALESCE(architecture->'output_modalities', '[]'::jsonb)) AS mod(val)
          WHERE LOWER(TRIM(mod.val)) <> 'text'
        )
        OR (
          COALESCE(architecture->>'modality', '') LIKE '%->%'
          AND LOWER(SPLIT_PART(architecture->>'modality', '->', 2)) <> 'text'
        )
      )
  `;
  await db`
    UPDATE openrouter_models
    SET "isActive" = FALSE, is_available = FALSE, updated_at = now()
    WHERE LOWER(split_part(id, ':', 1)) IN (
      'google/gemini-4-carbon',
      'google/gemini-4-neon',
      'google/gemini-4-hydrogen'
    )
  `;
  invalidateModelCatalog(db);
  console.log("[updateModels] Cache du catalogue invalidé.");

  const chatCount = combinedModels.filter((m) => m.type === "chat").length;
  const audioCount = combinedModels.filter((m) => m.type === "audio").length;
  const imageCount = combinedModels.filter((m) => m.type === "image").length;
  const orCount = combinedModels.filter(
    (m) => m.fournisseur === "openrouter"
  ).length;
  const cometCount = combinedModels.filter(
    (m) => m.fournisseur === "cometapi"
  ).length;
  const instaboxCount = combinedModels.filter(
    (m) => m.fournisseur === "mai-api"
  ).length;

  console.log(
    `[updateModels] ${result.upserted} modèle(s) synchronisé(s), ${result.retired} archivé(s) (Chat: ${chatCount}, Audio: ${audioCount}, Image: ${imageCount}). Fournisseurs : OpenRouter (${orCount}), CometAPI (${cometCount}), Instabox (${instaboxCount}). Durée : ${Date.now() - startedMs} ms.`
  );
  if (conflicts.length) {
    const kept = resolutions.filter((r) => r.choice === "database").length;
    const upstream = resolutions.filter((r) => r.choice === "upstream").length;
    const deleted = deletedIds.size;
    const details = [
      `${kept} conservé(s) en base de données`,
      `${upstream} pris depuis l'amont`,
    ];
    if (deleted) details.push(`${deleted} supprimé(s)`);
    console.log(
      `[updateModels] ${conflicts.length} conflit(s) base de données/amont : ${details.join(", ")}.`
    );
  }

  const targetAppUrl = (env("APP_URL") || env("NEXT_PUBLIC_APP_URL") || "")
    .trim()
    .replace(/\/+$/, "");
  const cronSecret = env("CRON_SECRET")?.trim();
  if (targetAppUrl && cronSecret) {
    try {
      const revalidateRes = await (options.fetcher ?? fetch)(
        `${targetAppUrl}/api/admin/cache/revalidate`,
        {
          body: JSON.stringify({ tags: ["models"] }),
          headers: {
            Authorization: `Bearer ${cronSecret}`,
            "Content-Type": "application/json",
          },
          method: "POST",
          signal: AbortSignal.timeout(5000),
        }
      );
      console.log(
        `[updateModels] Revalidation Next.js (/api/admin/cache/revalidate) : HTTP ${revalidateRes.status}.`
      );
    } catch (err) {
      console.warn(
        "[updateModels] Invalidation du cache /api/admin/cache/revalidate ignorée :",
        err instanceof Error ? err.message : err
      );
    }
  }

  return {
    ...result,
    audioCount,
    chatCount,
    cometCount,
    conflicts: conflicts.length,
    conflictsDeleted: deletedIds.size,
    conflictsKeptInDatabase: resolutions.filter((r) => r.choice === "database")
      .length,
    conflictsTakenFromUpstream: resolutions.filter(
      (r) => r.choice === "upstream"
    ).length,
    imageCount,
    instaboxCount,
    openrouterCount: orCount,
    total: combinedModels.length,
  };
}

async function persistModels(
  sql: SqlClient,
  models: JsonObject[],
  startedAt: string
) {
  const rows = await sql`
    SELECT * FROM sync_openrouter_models(${JSON.stringify(
      models
    )}::jsonb, ${startedAt}::timestamptz)
  `;
  if (!rows[0])
    throw new Error("La synchronisation n'a retourné aucun résultat.");
  return rows[0] as { upserted: number; retired: number; skipped: boolean };
}

async function loadStoredSyncModels(
  sql: SqlClient
): Promise<StoredSyncModel[]> {
  return (await sql`
    SELECT id, model_number, name, description, context_length,
      max_output_tokens, architecture, pricing, supported_parameters,
      type, provider, fournisseur, upstream, overrides
    FROM openrouter_models
  `) as StoredSyncModel[];
}

// Point d'entrée programmatique de synchronisation du catalogue.
export default async function runModelSync() {
  return await updateModels();
}

async function runFromCli() {
  console.log(
    "[updateModels] Chargement des variables d'environnement locales (.env / .env.local)..."
  );
  const { loadLocalEnv } = await import("./cli-env.ts");
  loadLocalEnv();
  console.log("[updateModels] Lancement de la synchronisation locale...");
  await runModelSync();
  console.log("[updateModels] Synchronisation locale terminée.");
}

const invokedFile = process.argv[1];
if (
  typeof import.meta.url === "string" &&
  import.meta.url.startsWith("file:") &&
  invokedFile &&
  path.resolve(invokedFile) === fileURLToPath(import.meta.url)
) {
  runFromCli().catch((error) => {
    console.error(
      "[updateModels] Échec :",
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  });
}
