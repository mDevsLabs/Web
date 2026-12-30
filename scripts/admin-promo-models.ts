import { randomUUID } from "node:crypto";
import type * as readline from "node:readline/promises";
import type { SqlClient } from "../lib/ai/openrouter-models.ts";
import {
  buildDefaultPromoModelId,
  type DiscoveredOpenAiModel,
  discoverOpenAiCompatibleModels,
  formatPromoEndDateFr,
  formatPromoRemainingFr,
  getPromoLifecycleStatus,
  PROMO_MIN_TIERS,
  type PromoAuthMode,
  parsePromoDurationInput,
  promoEnvVarSchema,
  promoExtraHeadersSchema,
  promoMinTierSchema,
  promoModelIdSchema,
  promoSlugSchema,
  slugifyPromoName,
  testOpenAiCompatibleChatCompletion,
  validatePromoBaseUrl,
} from "../lib/ai/promo-models-shared.ts";
import type { CanonicalTier } from "../lib/auth/plan.ts";
import {
  decrypt,
  encrypt,
  isEncryptionConfigured,
  promoApiProviderSecretContext,
} from "../lib/mcp/encryption.ts";
import { isBackOrCancel, isYes, waitEnter } from "./admin-shared.ts";
import { tui, withActivity } from "./admin-tui.ts";

/**
 * Gestionnaire CLI interactif des fournisseurs API compatibles OpenAI et des
 * modèles temporaires / promotionnels (`bun admin modeles promo`).
 *
 * Permet de :
 *  - déclarer des Base URLs tierces (hors OpenRouter et CometAPI) avec clé API
 *    chiffrée via `MCP_ENCRYPTION_KEY`, variable d'environnement ou sans clé ;
 *  - découvrir automatiquement les modèles exposés par `GET {baseUrl}/models`,
 *    les filtrer par mot-clé et les importer avec une durée limitée ;
 *  - prolonger, activer/désactiver, supprimer et tester en direct
 *    (`POST {baseUrl}/chat/completions`) les modèles promotionnels.
 */

type DbPromoProvider = {
  apiKeyEncrypted: string | null;
  apiKeyEnvVar: string | null;
  authMode: PromoAuthMode;
  baseUrl: string;
  createdAt: Date | string;
  defaultProviderLabel: string | null;
  extraHeaders: Record<string, string> | null;
  id: string;
  isActive: boolean;
  name: string;
  slug: string;
  updatedAt: Date | string;
};

type DbPromoModel = {
  architecture: {
    input_modalities?: string[];
    modality?: string;
    output_modalities?: string[];
  } | null;
  badgeLabel: string;
  description: string;
  expiresAt: Date | string;
  id: string;
  isActive: boolean;
  labProvider: string;
  maxContext: number;
  maxOutput: number;
  minTier: CanonicalTier;
  name: string;
  providerId: string;
  providerIsActive: boolean;
  providerName: string;
  providerSlug: string;
  reasoning: Record<string, unknown> | null;
  startsAt: Date | string;
  supportedParameters: string[] | null;
  upstreamModelId: string;
};

async function assertPromoTablesExist(sql: SqlClient): Promise<void> {
  const rows = await sql`
    SELECT
      to_regclass(format('%I.%I', current_schema(), 'PromoApiProvider')) AS providers_tbl,
      to_regclass(format('%I.%I', current_schema(), 'PromoModel')) AS models_tbl
  `;
  const row = rows[0] as
    | { models_tbl: string | null; providers_tbl: string | null }
    | undefined;
  if (!row?.providers_tbl || !row?.models_tbl) {
    throw new Error(
      "Les tables PromoApiProvider / PromoModel sont absentes de cette base. Appliquez d'abord la migration 0165 (`pnpm db:migrate`)."
    );
  }
}

async function listProviders(sql: SqlClient): Promise<DbPromoProvider[]> {
  return (await sql`
    SELECT
      "id", "slug", "name", "baseUrl", "authMode", "apiKeyEncrypted",
      "apiKeyEnvVar", "extraHeaders", "defaultProviderLabel", "isActive",
      "createdAt", "updatedAt"
    FROM "PromoApiProvider"
    ORDER BY "isActive" DESC, "name" ASC
  `) as DbPromoProvider[];
}

async function listPromoModels(sql: SqlClient): Promise<DbPromoModel[]> {
  return (await sql`
    SELECT
      m."id",
      m."providerId",
      m."upstreamModelId",
      m."name",
      m."description",
      m."labProvider",
      m."badgeLabel",
      m."minTier",
      m."maxContext",
      m."maxOutput",
      m."architecture",
      m."supportedParameters",
      m."reasoning",
      m."startsAt",
      m."expiresAt",
      m."isActive",
      p."slug" AS "providerSlug",
      p."name" AS "providerName",
      p."isActive" AS "providerIsActive"
    FROM "PromoModel" m
    INNER JOIN "PromoApiProvider" p ON p."id" = m."providerId"
    ORDER BY m."isActive" DESC, m."expiresAt" ASC, m."name" ASC
  `) as DbPromoModel[];
}

async function revalidateModelsCache(): Promise<void> {
  const targetAppUrl = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!targetAppUrl || !cronSecret) {
    console.log(
      tui.dim(
        "  Cache Next.js : revalidation HTTP ignorée (APP_URL ou CRON_SECRET absent)."
      )
    );
    return;
  }
  try {
    const res = await fetch(`${targetAppUrl}/api/admin/cache/revalidate`, {
      body: JSON.stringify({ tags: ["models"] }),
      headers: {
        Authorization: `Bearer ${cronSecret}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      console.log(tui.ok("  Cache catalogue Next.js (tag: models) revalidé."));
    } else {
      console.log(
        tui.warn(
          `  Revalidation du cache /api/admin/cache/revalidate : HTTP ${res.status}.`
        )
      );
    }
  } catch (error) {
    console.log(
      tui.warn(
        `  Revalidation cache ignorée : ${error instanceof Error ? error.message : String(error)}`
      )
    );
  }
}

function resolveCliProviderApiKey(provider: DbPromoProvider): string | null {
  if (provider.authMode === "none") {
    return null;
  }
  if (provider.authMode === "env") {
    const envVar = provider.apiKeyEnvVar?.trim() ?? "";
    if (!envVar) {
      throw new Error(
        `Aucune variable d'environnement définie pour le fournisseur « ${provider.slug} ».`
      );
    }
    const val = process.env[envVar]?.trim();
    if (!val) {
      throw new Error(
        `Variable d'environnement « ${envVar} » introuvable dans votre environnement local (.env / .env.local).`
      );
    }
    return val;
  }
  const encrypted = provider.apiKeyEncrypted?.trim() ?? "";
  if (!encrypted) {
    throw new Error(
      `Aucune clé chiffrée enregistrée pour le fournisseur « ${provider.slug} ».`
    );
  }
  if (!isEncryptionConfigured()) {
    throw new Error(
      "MCP_ENCRYPTION_KEY est absente ou trop courte (< 32 octets) pour déchiffrer la clé API."
    );
  }
  const plain = decrypt(
    encrypted,
    promoApiProviderSecretContext({ providerId: provider.id })
  );
  if (!plain) {
    throw new Error(
      `Déchiffrement impossible pour « ${provider.slug} » : vérifiez que MCP_ENCRYPTION_KEY correspond à celle utilisée lors de l'enregistrement.`
    );
  }
  return plain;
}

function describeAuthMode(provider: DbPromoProvider): string {
  if (provider.authMode === "none") {
    return "Aucune";
  }
  if (provider.authMode === "env") {
    return `env:${provider.apiKeyEnvVar || "?"}`;
  }
  return provider.apiKeyEncrypted ? "Clé chiffrée (AES-GCM)" : "Clé absente";
}

function formatStatusBadge(model: DbPromoModel): string {
  if (!model.providerIsActive) {
    return tui.warn("FOURNISSEUR INACTIF");
  }
  const status = getPromoLifecycleStatus(
    { expiresAt: model.expiresAt, startsAt: model.startsAt },
    model.isActive
  );
  if (status === "active") {
    return tui.ok(`ACTIF (${formatPromoRemainingFr(model.expiresAt)})`);
  }
  if (status === "scheduled") {
    return tui.cyan(`PLANIFIÉ (début ${formatPromoEndDateFr(model.startsAt)})`);
  }
  if (status === "expired") {
    return tui.err("EXPIRÉ");
  }
  return tui.dim("INACTIF");
}

function printOverview(
  providers: DbPromoProvider[],
  models: DbPromoModel[]
): void {
  console.log(
    `\n${tui.bold("Fournisseurs API promotionnels (OpenAI-compatibles)")}`
  );
  if (providers.length === 0) {
    console.log(tui.dim("  Aucun fournisseur personnalisé configuré."));
  } else {
    const countByProvider = new Map<string, number>();
    for (const model of models) {
      countByProvider.set(
        model.providerId,
        (countByProvider.get(model.providerId) ?? 0) + 1
      );
    }
    console.table(
      providers.map((provider, idx) => ({
        Actif: provider.isActive ? "Oui" : "Non",
        Auth: describeAuthMode(provider),
        "Base URL": provider.baseUrl,
        Modèles: countByProvider.get(provider.id) ?? 0,
        "N°": `#${idx + 1}`,
        Nom: provider.name,
        Slug: provider.slug,
      }))
    );
  }

  console.log(`\n${tui.bold("Modèles temporaires & promotionnels")}`);
  if (models.length === 0) {
    console.log(tui.dim("  Aucun modèle promotionnel enregistré."));
  } else {
    for (const [idx, model] of models.entries()) {
      console.log(
        `  #${idx + 1} ${tui.bold(model.name)} ${tui.dim(`(${model.id})`)} — ${formatStatusBadge(model)}`
      );
      console.log(
        tui.dim(
          `     API: ${model.providerSlug} -> ${model.upstreamModelId} | Forfait min: ${model.minTier} | Badge: « ${model.badgeLabel} » | Fin: ${formatPromoEndDateFr(model.expiresAt)}`
        )
      );
    }
  }
}

async function checkModelIdCollision(
  sql: SqlClient,
  candidateId: string,
  allowExistingPromoId?: string
): Promise<"ok" | "openrouter_conflict" | "promo_exists"> {
  const orRows = await sql`
    SELECT id FROM openrouter_models
    WHERE LOWER(id) = LOWER(${candidateId})
    LIMIT 1
  `.catch(() => []);
  if (orRows.length > 0) {
    return "openrouter_conflict";
  }

  const promoRows = await sql`
    SELECT id FROM "PromoModel"
    WHERE LOWER(id) = LOWER(${candidateId})
    LIMIT 1
  `;
  if (
    promoRows.length > 0 &&
    (!allowExistingPromoId ||
      String(promoRows[0]?.id).toLowerCase() !==
        allowExistingPromoId.toLowerCase())
  ) {
    return "promo_exists";
  }
  return "ok";
}

function selectDiscoveredModels(
  input: string,
  list: DiscoveredOpenAiModel[]
): DiscoveredOpenAiModel[] {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Sélection vide.");
  }
  if (trimmed.toLowerCase() === "tous") {
    return list;
  }
  const byId = new Map(list.map((m) => [m.id.toLowerCase(), m]));
  const selected = new Map<string, DiscoveredOpenAiModel>();

  for (const part of trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const range = part.match(/^#?(\d+)\s*-\s*#?(\d+)$/);
    if (range) {
      const start = Number.parseInt(range[1], 10);
      const end = Number.parseInt(range[2], 10);
      if (start < 1 || end < start || end > list.length || end - start > 500) {
        throw new Error(`Plage invalide : « ${part} ».`);
      }
      for (let i = start; i <= end; i += 1) {
        const item = list[i - 1];
        if (item) {
          selected.set(item.id, item);
        }
      }
      continue;
    }

    const indexMatch = part.match(/^#?(\d+)$/);
    if (indexMatch) {
      const idx = Number.parseInt(indexMatch[1], 10);
      const item = list[idx - 1];
      if (!item) {
        throw new Error(`Numéro hors plage : ${part}.`);
      }
      selected.set(item.id, item);
      continue;
    }

    const byKey = byId.get(part.toLowerCase());
    if (!byKey) {
      throw new Error(`Modèle introuvable dans les résultats : « ${part} ».`);
    }
    selected.set(byKey.id, byKey);
  }

  if (selected.size === 0) {
    throw new Error("Aucun modèle sélectionné.");
  }
  return [...selected.values()];
}

async function promptAuthConfig(
  rl: readline.Interface,
  providerId: string,
  current?: Pick<
    DbPromoProvider,
    "apiKeyEncrypted" | "apiKeyEnvVar" | "authMode"
  >
): Promise<{
  apiKeyEncrypted: string | null;
  apiKeyEnvVar: string | null;
  authMode: PromoAuthMode;
}> {
  console.log("\nMode d'authentification auprès de l'API distante :");
  console.log(
    "  1. Clé API chiffrée en base de données (AES-256-GCM via MCP_ENCRYPTION_KEY)"
  );
  console.log(
    "  2. Nom d'une variable d'environnement (ex. PROMO_GROQ_API_KEY)"
  );
  console.log("  3. Aucune authentification (endpoint public ou local)");
  const defaultChoice =
    current?.authMode === "env"
      ? "2"
      : current?.authMode === "none"
        ? "3"
        : "1";
  const choice =
    (await rl.question(`Choix [1-3, défaut ${defaultChoice}] : `)).trim() ||
    defaultChoice;

  if (choice === "3") {
    return {
      apiKeyEncrypted: null,
      apiKeyEnvVar: null,
      authMode: "none",
    };
  }

  if (choice === "2") {
    const rawEnv = (
      await rl.question(
        `Nom de la variable d'environnement${current?.apiKeyEnvVar ? ` [${current.apiKeyEnvVar}]` : ""} : `
      )
    ).trim();
    const envVar = promoEnvVarSchema.parse(
      rawEnv || current?.apiKeyEnvVar || ""
    );
    if (!process.env[envVar]?.trim()) {
      console.log(
        tui.warn(
          `  Attention : ${envVar} n'est pas définie dans votre environnement local. Pensez à l'ajouter en local et sur Vercel.`
        )
      );
    }
    return {
      apiKeyEncrypted: null,
      apiKeyEnvVar: envVar,
      authMode: "env",
    };
  }

  if (!isEncryptionConfigured()) {
    throw new Error(
      "MCP_ENCRYPTION_KEY est absente ou trop courte (< 32 octets). Configurez-la ou choisissez le mode 2 (variable d'environnement)."
    );
  }
  const promptLabel = current?.apiKeyEncrypted
    ? "Nouvelle clé API (Entrée pour conserver la clé chiffrée actuelle) : "
    : "Clé API (sera chiffrée immédiatement en AES-256-GCM) : ";
  const rawKey = (await rl.question(promptLabel)).trim();
  if (!rawKey && current?.apiKeyEncrypted && current.authMode === "encrypted") {
    return {
      apiKeyEncrypted: current.apiKeyEncrypted,
      apiKeyEnvVar: null,
      authMode: "encrypted",
    };
  }
  if (!rawKey) {
    throw new Error("Une clé API non vide est requise pour le mode chiffré.");
  }
  const encrypted = encrypt(
    rawKey,
    promoApiProviderSecretContext({ providerId })
  );
  return {
    apiKeyEncrypted: encrypted,
    apiKeyEnvVar: null,
    authMode: "encrypted",
  };
}

async function promptExtraHeaders(
  rl: readline.Interface,
  current: Record<string, string> = {}
): Promise<Record<string, string>> {
  const hasCurrent = Object.keys(current).length > 0;
  const raw = (
    await rl.question(
      `En-têtes HTTP additionnels JSON optionnels${hasCurrent ? ` [${JSON.stringify(current)}, 'vide' pour effacer]` : " (Entrée = aucun)"} : `
    )
  ).trim();
  if (!raw) {
    return current;
  }
  if (raw.toLowerCase() === "vide" || raw === "{}") {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("JSON d'en-têtes HTTP invalide.");
  }
  return promoExtraHeadersSchema.parse(parsed);
}

async function promptMinTier(
  rl: readline.Interface,
  defaultTier: CanonicalTier = "free"
): Promise<CanonicalTier> {
  const raw = (
    await rl.question(
      `Forfait minimal (${PROMO_MIN_TIERS.join(" / ")}) [${defaultTier}] : `
    )
  )
    .trim()
    .toLowerCase();
  return promoMinTierSchema.parse(raw || defaultTier);
}

async function promptPromoWindow(
  rl: readline.Interface,
  defaults?: { expiresAt?: Date | string; startsAt?: Date | string }
): Promise<{ expiresAt: Date; startsAt: Date }> {
  const defaultStartLabel = defaults?.startsAt
    ? formatPromoEndDateFr(defaults.startsAt)
    : "maintenant";
  const rawStart = (
    await rl.question(
      `Début de disponibilité [${defaultStartLabel}] (Entrée = conserver/maintenant, ou date ex. 2027-01-10 09:00) : `
    )
  ).trim();

  let startsAt: Date;
  if (rawStart) {
    startsAt = parsePromoDurationInput(rawStart, Date.now());
  } else {
    startsAt = defaults?.startsAt ? new Date(defaults.startsAt) : new Date();
  }

  const rawEnd = (
    await rl.question(
      "Durée ou date de fin (ex. 24h, 7d, 14j, 30d, 2027-01-31, 31/01/2027 23:59) [7d] : "
    )
  ).trim();
  const expiresAt = parsePromoDurationInput(rawEnd || "7d", startsAt.getTime());

  if (expiresAt.getTime() <= startsAt.getTime()) {
    throw new Error(
      "La date de fin doit être strictement postérieure à la date de début."
    );
  }
  return { expiresAt, startsAt };
}

async function pickProviderInteractive(
  providers: DbPromoProvider[],
  rl: readline.Interface,
  label = "Fournisseur (#numéro ou slug) : "
): Promise<DbPromoProvider | null> {
  if (providers.length === 0) {
    console.log(
      tui.warn(
        "Aucun fournisseur configuré. Ajoutez d'abord un fournisseur API (option 1)."
      )
    );
    return null;
  }
  if (providers.length === 1) {
    console.log(
      tui.dim(
        `Fournisseur sélectionné automatiquement : ${providers[0].name} (${providers[0].slug})`
      )
    );
    return providers[0];
  }
  const raw = (await rl.question(label)).trim();
  if (!raw || isBackOrCancel(raw)) {
    return null;
  }
  const numMatch = raw.match(/^#?(\d+)$/);
  if (numMatch) {
    const idx = Number.parseInt(numMatch[1], 10) - 1;
    const found = providers[idx];
    if (!found) {
      throw new Error(`Fournisseur introuvable : ${raw}.`);
    }
    return found;
  }
  const bySlug = providers.find(
    (p) => p.slug.toLowerCase() === raw.toLowerCase()
  );
  if (!bySlug) {
    throw new Error(`Fournisseur introuvable : « ${raw} ».`);
  }
  return bySlug;
}

async function pickPromoModelInteractive(
  models: DbPromoModel[],
  rl: readline.Interface,
  label = "Modèle promotionnel (#numéro ou ID) : "
): Promise<DbPromoModel | null> {
  if (models.length === 0) {
    console.log(tui.warn("Aucun modèle promotionnel enregistré."));
    return null;
  }
  const raw = (await rl.question(label)).trim();
  if (!raw || isBackOrCancel(raw)) {
    return null;
  }
  const numMatch = raw.match(/^#?(\d+)$/);
  if (numMatch) {
    const idx = Number.parseInt(numMatch[1], 10) - 1;
    const found = models[idx];
    if (!found) {
      throw new Error(`Modèle introuvable : ${raw}.`);
    }
    return found;
  }
  const byId = models.find((m) => m.id.toLowerCase() === raw.toLowerCase());
  if (!byId) {
    throw new Error(`Modèle introuvable : « ${raw} ».`);
  }
  return byId;
}

async function persistPromoModelRecord(
  sql: SqlClient,
  record: {
    architecture: {
      input_modalities: string[];
      modality: string;
      output_modalities: string[];
    };
    badgeLabel: string;
    description: string;
    expiresAt: Date;
    id: string;
    labProvider: string;
    maxContext: number;
    maxOutput: number;
    minTier: CanonicalTier;
    name: string;
    providerId: string;
    reasoning: Record<string, unknown> | null;
    startsAt: Date;
    supportedParameters: string[];
    upstreamModelId: string;
  }
): Promise<void> {
  await sql`
    INSERT INTO "PromoModel" (
      "id", "providerId", "upstreamModelId", "name", "description",
      "labProvider", "badgeLabel", "minTier", "maxContext", "maxOutput",
      "architecture", "supportedParameters", "reasoning",
      "startsAt", "expiresAt", "isActive", "updatedAt"
    )
    VALUES (
      ${record.id},
      ${record.providerId}::uuid,
      ${record.upstreamModelId},
      ${record.name},
      ${record.description},
      ${record.labProvider},
      ${record.badgeLabel},
      ${record.minTier},
      ${record.maxContext},
      ${record.maxOutput},
      ${JSON.stringify(record.architecture)}::jsonb,
      ${JSON.stringify(record.supportedParameters)}::jsonb,
      ${record.reasoning ? JSON.stringify(record.reasoning) : null}::jsonb,
      ${record.startsAt.toISOString()}::timestamptz,
      ${record.expiresAt.toISOString()}::timestamptz,
      TRUE,
      now()
    )
    ON CONFLICT ("id") DO UPDATE SET
      "providerId" = EXCLUDED."providerId",
      "upstreamModelId" = EXCLUDED."upstreamModelId",
      "name" = EXCLUDED."name",
      "description" = EXCLUDED."description",
      "labProvider" = EXCLUDED."labProvider",
      "badgeLabel" = EXCLUDED."badgeLabel",
      "minTier" = EXCLUDED."minTier",
      "maxContext" = EXCLUDED."maxContext",
      "maxOutput" = EXCLUDED."maxOutput",
      "architecture" = EXCLUDED."architecture",
      "supportedParameters" = EXCLUDED."supportedParameters",
      "reasoning" = EXCLUDED."reasoning",
      "startsAt" = EXCLUDED."startsAt",
      "expiresAt" = EXCLUDED."expiresAt",
      "isActive" = TRUE,
      "updatedAt" = now()
  `;
}

async function runDiscoverAndImportFlow(
  sql: SqlClient,
  provider: DbPromoProvider,
  rl: readline.Interface
): Promise<void> {
  const apiKey = resolveCliProviderApiKey(provider);
  const discovery = await withActivity(
    `Recherche automatique des modèles sur ${provider.baseUrl}/models…`,
    () =>
      discoverOpenAiCompatibleModels({
        apiKey,
        baseUrl: provider.baseUrl,
        extraHeaders: provider.extraHeaders ?? {},
      })
  );

  console.log(
    tui.ok(
      `  ${discovery.models.length} modèle(s) découvert(s) via ${discovery.endpointUrl}.`
    )
  );

  if (discovery.effectiveBaseUrl !== provider.baseUrl) {
    const updateUrl = await rl.question(
      `L'endpoint a répondu sur ${discovery.effectiveBaseUrl}. Mettre à jour la Base URL du fournisseur ? (O/n) : `
    );
    if (updateUrl.trim().toLowerCase() !== "n") {
      await sql`
        UPDATE "PromoApiProvider"
        SET "baseUrl" = ${discovery.effectiveBaseUrl}, "updatedAt" = now()
        WHERE "id" = ${provider.id}::uuid
      `;
      provider.baseUrl = discovery.effectiveBaseUrl;
      console.log(tui.ok(`  Base URL mise à jour : ${provider.baseUrl}`));
    }
  }

  if (discovery.models.length === 0) {
    console.log(
      tui.warn(
        "  Aucun modèle retourné par l'API. Vous pouvez utiliser l'ajout manuel (option 4)."
      )
    );
    return;
  }

  let filter = "";
  let offset = 0;

  while (true) {
    const needle = filter.trim().toLowerCase();
    const filtered = needle
      ? discovery.models.filter(
          (m) =>
            m.id.toLowerCase().includes(needle) ||
            m.name.toLowerCase().includes(needle) ||
            m.ownedBy.toLowerCase().includes(needle) ||
            m.description.toLowerCase().includes(needle)
        )
      : discovery.models;

    console.log(
      `\n${tui.bold(`Modèles découverts (${provider.name})`)} — Filtre : « ${filter || "tous"} » (${filtered.length}/${discovery.models.length})`
    );
    if (filtered.length === 0) {
      console.log(tui.dim("  Aucun modèle ne correspond à ce filtre."));
    } else {
      console.table(
        filtered.slice(offset, offset + 25).map((m, idx) => ({
          Contexte: m.contextLength.toLocaleString("fr-FR"),
          ID: m.id,
          "N°": `#${offset + idx + 1}`,
          Nom: m.name === m.id ? "-" : m.name,
          "Owned by": m.ownedBy,
          Sortie: m.maxOutputTokens.toLocaleString("fr-FR"),
        }))
      );
      if (filtered.length > 25) {
        console.log(
          tui.dim(
            `  Affichage ${offset + 1}–${Math.min(offset + 25, filtered.length)} sur ${filtered.length}`
          )
        );
      }
    }

    console.log(
      "  [f] Filtrer par mot-clé · [n/p] Page suiv./préc. · [s] Sélectionner et importer · [0] Retour"
    );
    const action = (await rl.question("Action : ")).trim().toLowerCase();
    if (!action || action === "0" || isBackOrCancel(action)) {
      return;
    }
    if (action === "f" || action.startsWith("f ")) {
      filter =
        action.length > 2
          ? action.slice(2).trim()
          : (await rl.question("Mot-clé (vide = tout afficher) : ")).trim();
      offset = 0;
      continue;
    }
    if (action === "n") {
      if (offset + 25 < filtered.length) {
        offset += 25;
      }
      continue;
    }
    if (action === "p") {
      offset = Math.max(0, offset - 25);
      continue;
    }
    if (action !== "s") {
      console.log(tui.warn("Action non reconnue."));
      continue;
    }

    const selectionRaw = (
      await rl.question(
        "Modèles à importer (ex. #1 ; #1,#3 ; #1-#5 ; ID exact ; tous) : "
      )
    ).trim();
    const chosen = selectDiscoveredModels(selectionRaw, filtered);

    const { startsAt, expiresAt } = await promptPromoWindow(rl);
    const minTier = await promptMinTier(rl, "free");
    const badgeLabel =
      (
        await rl.question("Libellé du badge dans le sélecteur [Promo] : ")
      ).trim() || "Promo";
    const defaultLab =
      provider.defaultProviderLabel?.trim() ||
      slugifyPromoName(provider.slug) ||
      "promo";

    const recordsToSave: Parameters<typeof persistPromoModelRecord>[1][] = [];

    for (const item of chosen) {
      const suggestedId = buildDefaultPromoModelId(provider.slug, item.id);
      let modelId = suggestedId;
      let displayName = item.name || item.id;
      let description = item.description;
      let labProvider =
        item.ownedBy && item.ownedBy !== "promo" ? item.ownedBy : defaultLab;
      let maxContext = item.contextLength;
      let maxOutput = item.maxOutputTokens;
      let supportsTools = item.supportedParameters.includes("tools");
      let supportsVision = item.architecture.input_modalities.includes("image");
      let supportsReasoning = Boolean(item.reasoning);

      if (chosen.length === 1) {
        console.log(`\n${tui.bold(`Configuration de ${item.id}`)}`);
        const customIdRaw = (
          await rl.question(`Identifiant dans mAI [${suggestedId}] : `)
        ).trim();
        modelId = promoModelIdSchema.parse(customIdRaw || suggestedId);

        const customName = (
          await rl.question(`Nom d'affichage [${displayName}] : `)
        ).trim();
        if (customName) {
          displayName = customName;
        }

        const customDesc = (
          await rl.question(
            `Description${description ? ` [${description.slice(0, 60)}]` : " (optionnel)"} : `
          )
        ).trim();
        if (customDesc) {
          description = customDesc;
        }

        const customLab = (
          await rl.question(
            `Laboratoire / logo [${labProvider}] (ex. openai, deepseek, mistral, groq, promo) : `
          )
        ).trim();
        if (customLab) {
          labProvider = customLab;
        }

        const ctxRaw = (
          await rl.question(`Contexte max en tokens [${maxContext}] : `)
        ).trim();
        if (ctxRaw) {
          const parsedCtx = Number.parseInt(ctxRaw, 10);
          if (Number.isSafeInteger(parsedCtx) && parsedCtx > 0) {
            maxContext = parsedCtx;
          }
        }

        const outRaw = (
          await rl.question(`Sortie max en tokens [${maxOutput}] : `)
        ).trim();
        if (outRaw) {
          const parsedOut = Number.parseInt(outRaw, 10);
          if (Number.isSafeInteger(parsedOut) && parsedOut > 0) {
            maxOutput = parsedOut;
          }
        }

        const toolsAns = (
          await rl.question(
            `Prend en charge les outils (Agent / plugins) ? (${supportsTools ? "O/n" : "o/N"}) : `
          )
        ).trim();
        if (toolsAns) {
          supportsTools = isYes(toolsAns);
        }

        const visionAns = (
          await rl.question(
            `Prend en charge les images (Vision) ? (${supportsVision ? "O/n" : "o/N"}) : `
          )
        ).trim();
        if (visionAns) {
          supportsVision = isYes(visionAns);
        }

        const reasonAns = (
          await rl.question(
            `Modèle à raisonnement (Thinking) ? (${supportsReasoning ? "O/n" : "o/N"}) : `
          )
        ).trim();
        if (reasonAns) {
          supportsReasoning = isYes(reasonAns);
        }
      }

      const collision = await checkModelIdCollision(sql, modelId);
      if (collision === "openrouter_conflict") {
        throw new Error(
          `Collision avec un modèle OpenRouter existant pour « ${modelId} ». Choisissez un identifiant distinct (ex. promo/${provider.slug}/...).`
        );
      }
      if (collision === "promo_exists") {
        console.log(
          tui.warn(
            `  Le modèle promotionnel « ${modelId} » existe déjà : il sera mis à jour.`
          )
        );
      }

      const inputModalities = supportsVision ? ["text", "image"] : ["text"];
      const supportedParameters = [
        ...new Set([
          ...item.supportedParameters.filter((p) => p !== "tools"),
          "temperature",
          "top_p",
          "max_tokens",
          "stream",
          "stop",
          ...(supportsTools ? ["tools", "tool_choice"] : []),
          ...(supportsReasoning ? ["reasoning"] : []),
        ]),
      ];

      recordsToSave.push({
        architecture: {
          input_modalities: inputModalities,
          modality: `${inputModalities.join("+")}->text`,
          output_modalities: ["text"],
        },
        badgeLabel: badgeLabel.slice(0, 40),
        description,
        expiresAt,
        id: modelId,
        labProvider: labProvider.slice(0, 80),
        maxContext,
        maxOutput,
        minTier,
        name: displayName.slice(0, 160),
        providerId: provider.id,
        reasoning: supportsReasoning
          ? (item.reasoning ?? { default_enabled: true, mandatory: false })
          : null,
        startsAt,
        supportedParameters,
        upstreamModelId: item.id,
      });
    }

    console.log(`\n${tui.bold("Récapitulatif de l'import :")}`);
    console.table(
      recordsToSave.map((r) => ({
        Badge: r.badgeLabel,
        Fin: formatPromoEndDateFr(r.expiresAt),
        "Forfait min": r.minTier,
        "ID mAI": r.id,
        "ID amont": r.upstreamModelId,
        Labo: r.labProvider,
        Nom: r.name,
      }))
    );

    const confirm = (
      await rl.question(
        `Enregistrer ${recordsToSave.length} modèle(s) promotionnel(s) en base ? (O/n) : `
      )
    ).trim();
    if (confirm.toLowerCase() === "n" || confirm.toLowerCase() === "non") {
      console.log(tui.dim("Import annulé."));
      continue;
    }

    for (const record of recordsToSave) {
      await persistPromoModelRecord(sql, record);
    }
    console.log(
      tui.ok(
        `  ${recordsToSave.length} modèle(s) promotionnel(s) enregistré(s) avec succès.`
      )
    );
    await revalidateModelsCache();

    if (recordsToSave.length === 1) {
      const wantTest = await rl.question(
        "Tester ce modèle en direct sur POST /chat/completions maintenant ? (O/n) : "
      );
      if (wantTest.trim().toLowerCase() !== "n") {
        await runLiveModelTest(provider, recordsToSave[0].upstreamModelId);
      }
    }
    return;
  }
}

async function runLiveModelTest(
  provider: DbPromoProvider,
  upstreamModelId: string
): Promise<boolean> {
  const apiKey = resolveCliProviderApiKey(provider);
  const res = await withActivity(
    `Test POST ${provider.baseUrl}/chat/completions (${upstreamModelId})…`,
    () =>
      testOpenAiCompatibleChatCompletion({
        apiKey,
        baseUrl: provider.baseUrl,
        extraHeaders: provider.extraHeaders ?? {},
        upstreamModelId,
      })
  );

  if (res.ok) {
    console.log(
      tui.ok(
        `  Test réussi (HTTP ${res.status}, ${res.latencyMs} ms)${res.modelReturned ? ` · modèle retourné : ${res.modelReturned}` : ""}`
      )
    );
    console.log(tui.dim(`  Aperçu : ${res.preview}`));
    return true;
  }
  console.log(
    tui.err(
      `  Échec du test (${res.latencyMs} ms) : ${res.error ?? `HTTP ${res.status}`}`
    )
  );
  return false;
}

async function addProviderInteractive(
  sql: SqlClient,
  rl: readline.Interface
): Promise<void> {
  console.log(`\n${tui.bold("Nouveau fournisseur API OpenAI-compatible")}`);
  const name = (
    await rl.question("Nom du fournisseur (ex. Groq Promo, Cerebras Event) : ")
  ).trim();
  if (!name || isBackOrCancel(name)) {
    return;
  }
  const suggestedSlug = slugifyPromoName(name);
  const slugRaw = (await rl.question(`Slug [${suggestedSlug}] : `)).trim();
  const slug = promoSlugSchema.parse(slugRaw || suggestedSlug);

  const baseUrlRaw = (
    await rl.question("Base URL (ex. https://api.groq.com/openai/v1) : ")
  ).trim();
  const baseUrl = validatePromoBaseUrl(baseUrlRaw);

  const providerId = randomUUID();
  const auth = await promptAuthConfig(rl, providerId);
  const extraHeaders = await promptExtraHeaders(rl);
  const defaultLab =
    (
      await rl.question(
        `Laboratoire/logo par défaut pour les modèles [${slug}] : `
      )
    ).trim() || slug;

  const [created] = (await sql`
    INSERT INTO "PromoApiProvider" (
      "id", "slug", "name", "baseUrl", "authMode", "apiKeyEncrypted",
      "apiKeyEnvVar", "extraHeaders", "defaultProviderLabel", "isActive"
    )
    VALUES (
      ${providerId}::uuid,
      ${slug},
      ${name.slice(0, 120)},
      ${baseUrl},
      ${auth.authMode},
      ${auth.apiKeyEncrypted},
      ${auth.apiKeyEnvVar},
      ${JSON.stringify(extraHeaders)}::jsonb,
      ${defaultLab.slice(0, 80)},
      TRUE
    )
    RETURNING
      "id", "slug", "name", "baseUrl", "authMode", "apiKeyEncrypted",
      "apiKeyEnvVar", "extraHeaders", "defaultProviderLabel", "isActive",
      "createdAt", "updatedAt"
  `) as DbPromoProvider[];

  console.log(
    tui.ok(`  Fournisseur « ${created.name} » (${created.slug}) enregistré.`)
  );

  const discoverNow = await rl.question(
    "Lancer la recherche automatique des modèles (GET /models) maintenant ? (O/n) : "
  );
  if (discoverNow.trim().toLowerCase() !== "n") {
    await runDiscoverAndImportFlow(sql, created, rl);
  }
}

async function editProviderInteractive(
  sql: SqlClient,
  providers: DbPromoProvider[],
  rl: readline.Interface
): Promise<void> {
  const provider = await pickProviderInteractive(providers, rl);
  if (!provider) {
    return;
  }

  console.log(
    `\n${tui.bold(`Fournisseur : ${provider.name} (${provider.slug})`)}`
  );
  console.log(`  Base URL : ${provider.baseUrl}`);
  console.log(`  Auth     : ${describeAuthMode(provider)}`);
  console.log(`  Statut   : ${provider.isActive ? "Actif" : "Inactif"}`);
  console.log("  1. Modifier la Base URL");
  console.log(
    "  2. Modifier / faire tourner l'authentification (clé API / env)"
  );
  console.log("  3. Modifier les en-têtes HTTP additionnels");
  console.log(
    `  4. Basculer le statut (${provider.isActive ? "Actif -> INACTIF" : "Inactif -> ACTIF"})`
  );
  console.log("  5. Supprimer ce fournisseur (et ses modèles promo)");
  console.log("  0. Retour");

  const choice = (await rl.question("Choix [0-5] : ")).trim();
  if (!choice || choice === "0" || isBackOrCancel(choice)) {
    return;
  }

  if (choice === "1") {
    const rawUrl = (
      await rl.question(`Nouvelle Base URL [${provider.baseUrl}] : `)
    ).trim();
    if (!rawUrl) {
      return;
    }
    const nextUrl = validatePromoBaseUrl(rawUrl);
    await sql`
      UPDATE "PromoApiProvider"
      SET "baseUrl" = ${nextUrl}, "updatedAt" = now()
      WHERE "id" = ${provider.id}::uuid
    `;
    console.log(tui.ok(`  Base URL mise à jour : ${nextUrl}`));
    await revalidateModelsCache();
  } else if (choice === "2") {
    const auth = await promptAuthConfig(rl, provider.id, provider);
    await sql`
      UPDATE "PromoApiProvider"
      SET
        "authMode" = ${auth.authMode},
        "apiKeyEncrypted" = ${auth.apiKeyEncrypted},
        "apiKeyEnvVar" = ${auth.apiKeyEnvVar},
        "updatedAt" = now()
      WHERE "id" = ${provider.id}::uuid
    `;
    console.log(tui.ok("  Authentification du fournisseur mise à jour."));
    await revalidateModelsCache();
  } else if (choice === "3") {
    const headers = await promptExtraHeaders(rl, provider.extraHeaders ?? {});
    await sql`
      UPDATE "PromoApiProvider"
      SET "extraHeaders" = ${JSON.stringify(headers)}::jsonb, "updatedAt" = now()
      WHERE "id" = ${provider.id}::uuid
    `;
    console.log(tui.ok("  En-têtes HTTP mis à jour."));
  } else if (choice === "4") {
    const nextActive = !provider.isActive;
    await sql`
      UPDATE "PromoApiProvider"
      SET "isActive" = ${nextActive}, "updatedAt" = now()
      WHERE "id" = ${provider.id}::uuid
    `;
    console.log(
      tui.ok(
        `  Fournisseur ${provider.slug} -> ${nextActive ? "ACTIF" : "INACTIF"}.`
      )
    );
    await revalidateModelsCache();
  } else if (choice === "5") {
    const confirm = (
      await rl.question(
        `Supprimer définitivement « ${provider.name} » et tous ses modèles promo ? Tapez « ${provider.slug} » : `
      )
    ).trim();
    if (confirm !== provider.slug) {
      console.log(tui.dim("Suppression annulée."));
      return;
    }
    await sql`
      DELETE FROM "PromoApiProvider"
      WHERE "id" = ${provider.id}::uuid
    `;
    console.log(tui.ok(`  Fournisseur « ${provider.slug} » supprimé.`));
    await revalidateModelsCache();
  }
}

async function addManualPromoModelInteractive(
  sql: SqlClient,
  providers: DbPromoProvider[],
  rl: readline.Interface
): Promise<void> {
  const provider = await pickProviderInteractive(providers, rl);
  if (!provider) {
    return;
  }

  console.log(`\n${tui.bold(`Ajout manuel sur ${provider.name}`)}`);
  const upstreamModelId = (
    await rl.question(
      "Identifiant modèle côté API distante (upstreamModelId) : "
    )
  ).trim();
  if (!upstreamModelId || isBackOrCancel(upstreamModelId)) {
    return;
  }

  const suggestedId = buildDefaultPromoModelId(provider.slug, upstreamModelId);
  const idRaw = (
    await rl.question(`Identifiant exposé dans mAI [${suggestedId}] : `)
  ).trim();
  const id = promoModelIdSchema.parse(idRaw || suggestedId);
  const collision = await checkModelIdCollision(sql, id);
  if (collision === "openrouter_conflict") {
    throw new Error(
      `L'identifiant « ${id} » existe déjà dans OpenRouter. Choisissez un identifiant distinct.`
    );
  }

  const name =
    (await rl.question(`Nom d'affichage [${upstreamModelId}] : `)).trim() ||
    upstreamModelId;
  const description = (await rl.question("Description (optionnel) : ")).trim();
  const labProvider =
    (
      await rl.question(
        `Laboratoire/logo [${provider.defaultProviderLabel || provider.slug}] : `
      )
    ).trim() ||
    provider.defaultProviderLabel ||
    provider.slug;
  const badgeLabel =
    (await rl.question("Badge affiché [Promo] : ")).trim() || "Promo";
  const minTier = await promptMinTier(rl, "free");
  const { startsAt, expiresAt } = await promptPromoWindow(rl);

  const ctxRaw = (await rl.question("Contexte max [128000] : ")).trim();
  const maxContext = ctxRaw ? Number.parseInt(ctxRaw, 10) : 128_000;
  const outRaw = (await rl.question("Sortie max [16384] : ")).trim();
  const maxOutput = outRaw ? Number.parseInt(outRaw, 10) : 16_384;
  if (
    !Number.isSafeInteger(maxContext) ||
    maxContext <= 0 ||
    !Number.isSafeInteger(maxOutput) ||
    maxOutput <= 0
  ) {
    throw new Error("Les limites de tokens doivent être des entiers positifs.");
  }

  const tools = isYes(
    (await rl.question("Supporte les outils (tools) ? (O/n) : ")).trim() || "o"
  );
  const vision = isYes(
    (await rl.question("Supporte les images (vision) ? (o/N) : ")).trim() || "n"
  );
  const reasoning = isYes(
    (await rl.question("Modèle à raisonnement ? (o/N) : ")).trim() || "n"
  );

  const inputModalities = vision ? ["text", "image"] : ["text"];
  const supportedParameters = [
    "temperature",
    "top_p",
    "max_tokens",
    "stream",
    "stop",
    ...(tools ? ["tools", "tool_choice"] : []),
    ...(reasoning ? ["reasoning"] : []),
  ];

  await persistPromoModelRecord(sql, {
    architecture: {
      input_modalities: inputModalities,
      modality: `${inputModalities.join("+")}->text`,
      output_modalities: ["text"],
    },
    badgeLabel: badgeLabel.slice(0, 40),
    description,
    expiresAt,
    id,
    labProvider: labProvider.slice(0, 80),
    maxContext,
    maxOutput,
    minTier,
    name: name.slice(0, 160),
    providerId: provider.id,
    reasoning: reasoning ? { default_enabled: true, mandatory: false } : null,
    startsAt,
    supportedParameters,
    upstreamModelId,
  });

  console.log(tui.ok(`  Modèle promotionnel « ${id} » enregistré.`));
  await revalidateModelsCache();

  const wantTest = await rl.question(
    "Tester ce modèle sur POST /chat/completions ? (O/n) : "
  );
  if (wantTest.trim().toLowerCase() !== "n") {
    await runLiveModelTest(provider, upstreamModelId);
  }
}

async function manageExistingModelInteractive(
  sql: SqlClient,
  models: DbPromoModel[],
  providers: DbPromoProvider[],
  rl: readline.Interface
): Promise<void> {
  const model = await pickPromoModelInteractive(models, rl);
  if (!model) {
    return;
  }

  console.log(`\n${tui.bold(`Modèle : ${model.name} (${model.id})`)}`);
  console.log(`  Statut  : ${formatStatusBadge(model)}`);
  console.log(`  Début   : ${formatPromoEndDateFr(model.startsAt)}`);
  console.log(`  Fin     : ${formatPromoEndDateFr(model.expiresAt)}`);
  console.log(`  Forfait : ${model.minTier} | Badge : « ${model.badgeLabel} »`);
  console.log("  1. Prolonger / modifier la date de fin");
  console.log(
    `  2. Basculer le statut (${model.isActive ? "Actif -> INACTIF" : "Inactif -> ACTIF"})`
  );
  console.log("  3. Modifier le forfait minimal ou le badge");
  console.log("  4. Tester en direct (POST /chat/completions)");
  console.log("  5. Supprimer ce modèle promotionnel");
  console.log("  0. Retour");

  const choice = (await rl.question("Choix [0-5] : ")).trim();
  if (!choice || choice === "0" || isBackOrCancel(choice)) {
    return;
  }

  if (choice === "1") {
    const baseMs = Math.max(Date.now(), new Date(model.expiresAt).getTime());
    const raw = (
      await rl.question(
        "Durée à ajouter (ex. 7d, 48h) ou nouvelle date exacte (ex. 2027-02-15) : "
      )
    ).trim();
    if (!raw) {
      return;
    }
    const nextExpiresAt = parsePromoDurationInput(raw, baseMs);
    if (nextExpiresAt.getTime() <= new Date(model.startsAt).getTime()) {
      throw new Error(
        "La nouvelle date de fin doit rester postérieure à la date de début."
      );
    }
    await sql`
      UPDATE "PromoModel"
      SET "expiresAt" = ${nextExpiresAt.toISOString()}::timestamptz,
          "isActive" = TRUE,
          "updatedAt" = now()
      WHERE "id" = ${model.id}
    `;
    console.log(
      tui.ok(
        `  Modèle « ${model.id} » prolongé jusqu'au ${formatPromoEndDateFr(nextExpiresAt)}.`
      )
    );
    await revalidateModelsCache();
  } else if (choice === "2") {
    const nextActive = !model.isActive;
    await sql`
      UPDATE "PromoModel"
      SET "isActive" = ${nextActive}, "updatedAt" = now()
      WHERE "id" = ${model.id}
    `;
    console.log(
      tui.ok(`  Modèle « ${model.id} » -> ${nextActive ? "ACTIF" : "INACTIF"}.`)
    );
    await revalidateModelsCache();
  } else if (choice === "3") {
    const nextTier = await promptMinTier(rl, model.minTier);
    const nextBadge =
      (await rl.question(`Nouveau badge [${model.badgeLabel}] : `)).trim() ||
      model.badgeLabel;
    await sql`
      UPDATE "PromoModel"
      SET "minTier" = ${nextTier},
          "badgeLabel" = ${nextBadge.slice(0, 40)},
          "updatedAt" = now()
      WHERE "id" = ${model.id}
    `;
    console.log(
      tui.ok(
        `  Modèle « ${model.id} » mis à jour (forfait min: ${nextTier}, badge: « ${nextBadge} »).`
      )
    );
    await revalidateModelsCache();
  } else if (choice === "4") {
    const provider = providers.find((p) => p.id === model.providerId);
    if (!provider) {
      throw new Error("Fournisseur parent introuvable.");
    }
    await runLiveModelTest(provider, model.upstreamModelId);
  } else if (choice === "5") {
    const confirm = await rl.question(
      `Supprimer définitivement « ${model.id} » ? (o/N) : `
    );
    if (!isYes(confirm)) {
      console.log(tui.dim("Suppression annulée."));
      return;
    }
    await sql`DELETE FROM "PromoModel" WHERE "id" = ${model.id}`;
    console.log(tui.ok(`  Modèle « ${model.id} » supprimé.`));
    await revalidateModelsCache();
  }
}

async function runDirectSubcommand(
  sql: SqlClient,
  args: string[]
): Promise<void> {
  const [sub, ...rest] = args;
  const action = (sub || "list").toLowerCase();

  if (action === "list" || action === "ls" || action === "status") {
    const [providers, models] = await Promise.all([
      listProviders(sql),
      listPromoModels(sql),
    ]);
    printOverview(providers, models);
    return;
  }

  if (action === "discover") {
    const slug = rest[0]?.trim();
    const filter = rest[1]?.trim().toLowerCase() ?? "";
    if (!slug) {
      console.error("Usage : bun admin modeles promo discover <slug> [filtre]");
      process.exitCode = 1;
      return;
    }
    const providers = await listProviders(sql);
    const provider = providers.find(
      (p) => p.slug.toLowerCase() === slug.toLowerCase()
    );
    if (!provider) {
      console.error(tui.err(`Fournisseur introuvable : « ${slug} ».`));
      process.exitCode = 1;
      return;
    }
    const apiKey = resolveCliProviderApiKey(provider);
    const result = await discoverOpenAiCompatibleModels({
      apiKey,
      baseUrl: provider.baseUrl,
      extraHeaders: provider.extraHeaders ?? {},
    });
    const list = filter
      ? result.models.filter(
          (m) =>
            m.id.toLowerCase().includes(filter) ||
            m.name.toLowerCase().includes(filter) ||
            m.ownedBy.toLowerCase().includes(filter)
        )
      : result.models;
    console.log(
      tui.ok(
        `${list.length} modèle(s) trouvé(s) sur ${result.endpointUrl}${filter ? ` (filtre: « ${filter} »)` : ""}.`
      )
    );
    console.table(
      list.map((m, idx) => ({
        Contexte: m.contextLength,
        ID: m.id,
        "N°": `#${idx + 1}`,
        "Owned by": m.ownedBy,
        Sortie: m.maxOutputTokens,
      }))
    );
    return;
  }

  if (action === "test") {
    const targetId = rest[0]?.trim();
    if (!targetId) {
      console.error("Usage : bun admin modeles promo test <modelId>");
      process.exitCode = 1;
      return;
    }
    const [providers, models] = await Promise.all([
      listProviders(sql),
      listPromoModels(sql),
    ]);
    const model = models.find(
      (m) => m.id.toLowerCase() === targetId.toLowerCase()
    );
    if (!model) {
      console.error(
        tui.err(`Modèle promotionnel introuvable : « ${targetId} ».`)
      );
      process.exitCode = 1;
      return;
    }
    const provider = providers.find((p) => p.id === model.providerId);
    if (!provider) {
      console.error(tui.err("Fournisseur parent introuvable."));
      process.exitCode = 1;
      return;
    }
    const ok = await runLiveModelTest(provider, model.upstreamModelId);
    if (!ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (action === "extend") {
    const targetId = rest[0]?.trim();
    const durationRaw = rest.slice(1).join(" ").trim();
    if (!targetId || !durationRaw) {
      console.error(
        "Usage : bun admin modeles promo extend <modelId> <durée|date>"
      );
      process.exitCode = 1;
      return;
    }
    const models = await listPromoModels(sql);
    const model = models.find(
      (m) => m.id.toLowerCase() === targetId.toLowerCase()
    );
    if (!model) {
      console.error(
        tui.err(`Modèle promotionnel introuvable : « ${targetId} ».`)
      );
      process.exitCode = 1;
      return;
    }
    const baseMs = Math.max(Date.now(), new Date(model.expiresAt).getTime());
    const nextExpiresAt = parsePromoDurationInput(durationRaw, baseMs);
    await sql`
      UPDATE "PromoModel"
      SET "expiresAt" = ${nextExpiresAt.toISOString()}::timestamptz,
          "isActive" = TRUE,
          "updatedAt" = now()
      WHERE "id" = ${model.id}
    `;
    console.log(
      tui.ok(
        `Modèle « ${model.id} » prolongé jusqu'au ${formatPromoEndDateFr(nextExpiresAt)}.`
      )
    );
    await revalidateModelsCache();
    return;
  }

  if (action === "toggle") {
    const targetId = rest[0]?.trim();
    if (!targetId) {
      console.error("Usage : bun admin modeles promo toggle <modelId>");
      process.exitCode = 1;
      return;
    }
    const updated = await sql`
      UPDATE "PromoModel"
      SET "isActive" = NOT "isActive", "updatedAt" = now()
      WHERE LOWER("id") = LOWER(${targetId})
      RETURNING "id", "isActive"
    `;
    if (updated.length === 0) {
      console.error(
        tui.err(`Modèle promotionnel introuvable : « ${targetId} ».`)
      );
      process.exitCode = 1;
      return;
    }
    const row = updated[0] as { id: string; isActive: boolean };
    console.log(
      tui.ok(`Modèle « ${row.id} » -> ${row.isActive ? "ACTIF" : "INACTIF"}.`)
    );
    await revalidateModelsCache();
    return;
  }

  if (action === "delete" || action === "rm") {
    const targetId = rest[0]?.trim();
    if (!targetId) {
      console.error("Usage : bun admin modeles promo delete <modelId>");
      process.exitCode = 1;
      return;
    }
    const deleted = await sql`
      DELETE FROM "PromoModel"
      WHERE LOWER("id") = LOWER(${targetId})
      RETURNING "id"
    `;
    if (deleted.length === 0) {
      console.error(
        tui.err(`Modèle promotionnel introuvable : « ${targetId} ».`)
      );
      process.exitCode = 1;
      return;
    }
    console.log(
      tui.ok(`Modèle « ${(deleted[0] as { id: string }).id} » supprimé.`)
    );
    await revalidateModelsCache();
    return;
  }

  console.error(
    `Sous-commande inconnue : « ${action} ». Sous-commandes : list, discover, test, extend, toggle, delete.`
  );
  process.exitCode = 1;
}

export async function runPromoModelsManager(
  sql: SqlClient,
  rl?: readline.Interface,
  args: string[] = []
): Promise<void> {
  await assertPromoTablesExist(sql);

  if (!rl || args.length > 0) {
    await runDirectSubcommand(sql, args);
    return;
  }

  while (true) {
    const [providers, models] = await Promise.all([
      listProviders(sql),
      listPromoModels(sql),
    ]);
    printOverview(providers, models);

    console.log("\nActions disponibles :");
    console.log("  1. Ajouter un fournisseur API (Base URL + clé / env)");
    console.log("  2. Modifier / basculer / supprimer un fournisseur API");
    console.log("  3. Rechercher & importer automatiquement (GET /models)");
    console.log("  4. Ajouter un modèle promotionnel manuellement");
    console.log("  5. Gérer / prolonger / tester / supprimer un modèle promo");
    console.log("  0. Retour");

    const choice = (await rl.question("\nVotre choix [0-5] : ")).trim();
    if (!choice || choice === "0" || isBackOrCancel(choice)) {
      return;
    }

    try {
      if (choice === "1") {
        await addProviderInteractive(sql, rl);
      } else if (choice === "2") {
        await editProviderInteractive(sql, providers, rl);
      } else if (choice === "3") {
        const provider = await pickProviderInteractive(providers, rl);
        if (provider) {
          await runDiscoverAndImportFlow(sql, provider, rl);
        }
      } else if (choice === "4") {
        await addManualPromoModelInteractive(sql, providers, rl);
      } else if (choice === "5") {
        await manageExistingModelInteractive(sql, models, providers, rl);
      } else {
        console.log(tui.warn("Choix invalide."));
      }
    } catch (error) {
      console.error(
        tui.err(
          `Erreur : ${error instanceof Error ? error.message : String(error)}`
        )
      );
      await waitEnter(rl);
    }
  }
}
