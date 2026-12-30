import { z } from "zod";
import type { ChatModelPromo, ChatModelReasoning } from "@/lib/ai/models/types";
import type { CanonicalTier, PaidTier } from "@/lib/auth/plan";

/**
 * Logique pure et validation pour les modèles promotionnels temporaires servis
 * par des APIs tierces compatibles OpenAI (`chat/completions`).
 *
 * Module volontairement client-safe (aucun import `server-only` ni base de
 * données) : partagé par le runtime serveur, l'UI du sélecteur de modèles, la
 * CLI d'administration (`scripts/admin-promo-models.ts`) et les tests unitaires.
 */

export const PROMO_FOURNISSEUR = "promo-api" as const;

export const PROMO_AUTH_MODES = ["encrypted", "env", "none"] as const;
export type PromoAuthMode = (typeof PROMO_AUTH_MODES)[number];

export const PROMO_MIN_TIERS = ["free", "plus", "pro", "max"] as const;

export type PromoLifecycleStatus =
  "active" | "expired" | "inactive" | "scheduled";

export const promoSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9_-]{1,63}$/,
    "Le slug doit contenir 2 à 64 caractères (lettres minuscules, chiffres, - ou _)."
  );

export const promoEnvVarSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Z][A-Z0-9_]{1,79}$/,
    "Le nom de variable d'environnement doit être en MAJUSCULES (ex. PROMO_GROQ_API_KEY)."
  );

export const promoModelIdSchema = z
  .string()
  .trim()
  .min(2, "L'identifiant du modèle doit contenir au moins 2 caractères.")
  .max(160, "L'identifiant du modèle ne peut pas dépasser 160 caractères.")
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$/,
    "L'identifiant ne peut contenir que des lettres, chiffres et . _ : / -"
  )
  .refine(
    (value) => !value.toLowerCase().includes(":batch"),
    "Les identifiants :batch ne sont pas autorisés."
  );

export const promoMinTierSchema = z.enum(PROMO_MIN_TIERS);

export const promoExtraHeadersSchema = z
  .record(z.string().trim().min(1).max(80), z.string().max(500))
  .refine(
    (headers) =>
      !Object.keys(headers).some(
        (key) => key.trim().toLowerCase() === "authorization"
      ),
    "L'en-tête Authorization ne doit pas être stocké dans extraHeaders (utilisez la configuration de clé API)."
  );

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]";
}

/**
 * Valide et normalise une Base URL OpenAI-compatible (sans `/` final).
 *
 * Exige HTTPS partout, avec tolérance explicite pour `http://localhost` /
 * `127.0.0.1` uniquement hors production (ou lorsque `allowLocalhost: true`).
 * Refuse les identifiants intégrés (`user:pass@`), les fragments et les
 * paramètres de requête.
 */
export function validatePromoBaseUrl(
  rawUrl: string,
  options?: { allowLocalhost?: boolean }
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error("La Base URL est obligatoire.");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      "Base URL invalide : saisissez une URL complète (ex. https://api.fournisseur.com/v1)."
    );
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      "La Base URL ne doit pas contenir d'identifiants intégrés (user:pass@)."
    );
  }

  if (parsed.search || parsed.hash) {
    throw new Error(
      "La Base URL ne doit pas contenir de paramètres de requête (?...) ni d'ancre (#...)."
    );
  }

  const allowLocalhost =
    options?.allowLocalhost ?? process.env.NODE_ENV !== "production";

  if (parsed.protocol === "https:") {
    // OK
  } else if (
    parsed.protocol === "http:" &&
    allowLocalhost &&
    isLocalHostname(parsed.hostname)
  ) {
    // Autorisé uniquement pour un serveur local de développement.
  } else {
    throw new Error(
      "La Base URL doit utiliser le protocole HTTPS (ex. https://api.fournisseur.com/v1)."
    );
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${normalizedPath}`;
}

/**
 * Transforme un nom libre en slug compatible `promoSlugSchema`.
 */
export function slugifyPromoName(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 64);
  return cleaned.length >= 2 ? cleaned : "promo-api";
}

/**
 * Construit un identifiant mAI distinct par défaut pour un modèle importé,
 * afin de coexister proprement sans écraser les modèles OpenRouter.
 */
export function buildDefaultPromoModelId(
  providerSlug: string,
  upstreamModelId: string
): string {
  const slug = slugifyPromoName(providerSlug);
  const sanitizedUpstream = upstreamModelId
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9._:/-]/g, "-")
    .replace(/^\/+|\/+$/g, "")
    .replace(/:batch/gi, "");
  const candidate = `promo/${slug}/${sanitizedUpstream || "model"}`;
  return candidate.slice(0, 160);
}

function toTimestampMs(value: Date | string): number {
  if (value instanceof Date) {
    return value.getTime();
  }
  return Date.parse(value);
}

/**
 * Indique si la fenêtre temporelle promotionnelle est actuellement ouverte
 * (`startsAt <= now < expiresAt`). Fail-closed si une date est illisible.
 */
export function isPromoWindowActive(
  promo:
    | Pick<ChatModelPromo, "expiresAt" | "startsAt">
    | {
        expiresAt: Date | string;
        startsAt: Date | string;
      },
  nowMs: number = Date.now()
): boolean {
  const start = toTimestampMs(promo.startsAt);
  const end = toTimestampMs(promo.expiresAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return false;
  }
  if (end <= start) {
    return false;
  }
  return nowMs >= start && nowMs < end;
}

/**
 * Retourne l'état courant d'un modèle promotionnel pour l'administration et
 * les diagnostics serveur.
 */
export function getPromoLifecycleStatus(
  promo: { expiresAt: Date | string; startsAt: Date | string },
  isActive: boolean,
  nowMs: number = Date.now()
): PromoLifecycleStatus {
  if (!isActive) {
    return "inactive";
  }
  const start = toTimestampMs(promo.startsAt);
  const end = toTimestampMs(promo.expiresAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return "expired";
  }
  if (nowMs < start) {
    return "scheduled";
  }
  if (nowMs >= end) {
    return "expired";
  }
  return "active";
}

/**
 * Convertit `minTier` vers le contrat `ModelTierAccess` du registre Agent.
 */
export function minTierToModelTierAccess(
  minTier: CanonicalTier
): PaidTier[] | "all" {
  if (minTier === "free") {
    return "all";
  }
  if (minTier === "plus") {
    return ["plus", "pro", "max"];
  }
  if (minTier === "pro") {
    return ["pro", "max"];
  }
  return ["max"];
}

/**
 * Libellé lisible en français du temps restant avant expiration.
 */
export function formatPromoRemainingFr(
  expiresAt: Date | string,
  nowMs: number = Date.now()
): string {
  const end = toTimestampMs(expiresAt);
  if (!Number.isFinite(end)) {
    return "Durée limitée";
  }
  const diffMs = end - nowMs;
  if (diffMs <= 0) {
    return "Expiré";
  }
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);

  if (days >= 2) {
    return `${days} j restants`;
  }
  if (days === 1) {
    const remHours = hours - 24;
    return remHours > 0 ? `1 j ${remHours} h restants` : "1 j restant";
  }
  if (hours >= 2) {
    return `${hours} h restantes`;
  }
  if (hours === 1) {
    const remMinutes = minutes - 60;
    return remMinutes > 0 ? `1 h ${remMinutes} min` : "1 h restante";
  }
  if (minutes >= 1) {
    return `${minutes} min restantes`;
  }
  return "Expire bientôt";
}

/**
 * Version ultra-compacte pour la ligne d'un modèle dans le sélecteur UI.
 */
export function formatPromoRemainingShortFr(
  expiresAt: Date | string,
  nowMs: number = Date.now()
): string {
  const end = toTimestampMs(expiresAt);
  if (!Number.isFinite(end)) {
    return "";
  }
  const diffMs = end - nowMs;
  if (diffMs <= 0) {
    return "Expiré";
  }
  const days = Math.floor(diffMs / 86_400_000);
  if (days >= 1) {
    return `${days} j`;
  }
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours >= 1) {
    return `${hours} h`;
  }
  const minutes = Math.max(1, Math.floor(diffMs / 60_000));
  return `${minutes} min`;
}

/**
 * Formate la date limite de disponibilité en français lisible.
 */
export function formatPromoEndDateFr(expiresAt: Date | string): string {
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Parse une durée relative (`24h`, `7d`, `7j`, `2w`, `1m`, `45min`) ou une
 * date absolue (ISO ou `JJ/MM/AAAA [HH:mm]`) à partir de `fromMs`.
 */
export function parsePromoDurationInput(
  rawInput: string,
  fromMs: number = Date.now()
): Date {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error("Une durée ou une date de fin est requise.");
  }

  const relative = trimmed.match(/^(\d+)\s*(min|m|h|d|j|w|s|mo|mois)$/i);
  if (relative) {
    const amount = Number.parseInt(relative[1], 10);
    const unit = relative[2].toLowerCase();
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("La durée doit être un entier strictement positif.");
    }
    let deltaMs = 0;
    if (unit === "min") {
      deltaMs = amount * 60_000;
    } else if (unit === "h") {
      deltaMs = amount * 3_600_000;
    } else if (unit === "d" || unit === "j") {
      deltaMs = amount * 86_400_000;
    } else if (unit === "w" || unit === "s") {
      deltaMs = amount * 7 * 86_400_000;
    } else {
      // `m` / `mo` / `mois` -> 30 jours calendaires
      deltaMs = amount * 30 * 86_400_000;
    }
    return new Date(fromMs + deltaMs);
  }

  // Format français JJ/MM/AAAA [HH:mm]
  const frDate = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/
  );
  if (frDate) {
    const day = Number.parseInt(frDate[1], 10);
    const month = Number.parseInt(frDate[2], 10);
    const year = Number.parseInt(frDate[3], 10);
    const hour = frDate[4] ? Number.parseInt(frDate[4], 10) : 23;
    const minute = frDate[5] ? Number.parseInt(frDate[5], 10) : 59;
    const date = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      throw new Error(`Date invalide : « ${trimmed} ».`);
    }
    return date;
  }

  // Format ISO ou YYYY-MM-DD[ HH:mm]
  const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T23:59:59Z`
    : trimmed.includes(" ") && !trimmed.includes("T")
      ? trimmed.replace(" ", "T")
      : trimmed;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(
      `Format de date/durée invalide : « ${trimmed} ». Exemples : 24h, 7d, 14j, 2027-01-31, 31/01/2027 23:59.`
    );
  }
  return parsed;
}

export type DiscoveredOpenAiModel = {
  architecture: {
    input_modalities: string[];
    modality: string;
    output_modalities: string[];
  };
  contextLength: number;
  created: number;
  description: string;
  id: string;
  maxOutputTokens: number;
  name: string;
  ownedBy: string;
  reasoning: ChatModelReasoning | null;
  supportedParameters: string[];
};

const rawUpstreamModelSchema = z
  .object({
    architecture: z
      .object({
        input_modalities: z.array(z.string()).optional(),
        modality: z.string().optional(),
        output_modalities: z.array(z.string()).optional(),
      })
      .passthrough()
      .optional(),
    context_length: z.number().optional(),
    context_window: z.number().optional(),
    created: z.number().optional(),
    description: z.string().optional(),
    id: z.string().trim().min(1),
    max_completion_tokens: z.number().optional(),
    max_context_length: z.number().optional(),
    max_model_len: z.number().optional(),
    max_output_tokens: z.number().optional(),
    name: z.string().optional(),
    owned_by: z.string().optional(),
    reasoning: z.record(z.string(), z.unknown()).nullable().optional(),
    supported_parameters: z.array(z.string()).optional(),
    top_provider: z
      .object({
        context_length: z.number().optional(),
        max_completion_tokens: z.number().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const rawModelsPayloadSchema = z.union([
  z.object({ data: z.array(z.unknown()) }).passthrough(),
  z.array(z.unknown()),
]);

function pickPositiveInt(
  candidates: ReadonlyArray<number | undefined>,
  fallback: number
): number {
  for (const candidate of candidates) {
    if (
      typeof candidate === "number" &&
      Number.isSafeInteger(candidate) &&
      candidate > 0 &&
      candidate <= 2_147_483_647
    ) {
      return candidate;
    }
  }
  return fallback;
}

function normalizeDiscoveredModel(raw: unknown): DiscoveredOpenAiModel | null {
  const parsed = rawUpstreamModelSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const item = parsed.data;

  const inputModalities = item.architecture?.input_modalities?.filter(
    Boolean
  ) ?? ["text"];
  const outputModalities = item.architecture?.output_modalities?.filter(
    Boolean
  ) ?? ["text"];
  const modality =
    item.architecture?.modality?.trim() ||
    `${inputModalities.join("+")}->${outputModalities.join("+")}`;

  const contextLength = pickPositiveInt(
    [
      item.context_length,
      item.context_window,
      item.max_context_length,
      item.max_model_len,
      item.top_provider?.context_length,
    ],
    128_000
  );

  const maxOutputTokens = pickPositiveInt(
    [
      item.max_output_tokens,
      item.max_completion_tokens,
      item.top_provider?.max_completion_tokens,
    ],
    16_384
  );

  const supportedParameters =
    item.supported_parameters && item.supported_parameters.length > 0
      ? [...new Set(item.supported_parameters.filter(Boolean))]
      : ["temperature", "top_p", "max_tokens", "stream", "stop", "tools"];

  let reasoning: ChatModelReasoning | null = null;
  if (item.reasoning && typeof item.reasoning === "object") {
    const r = item.reasoning;
    reasoning = {
      ...(typeof r.default_effort === "string"
        ? { default_effort: r.default_effort }
        : {}),
      ...(typeof r.default_enabled === "boolean"
        ? { default_enabled: r.default_enabled }
        : {}),
      ...(typeof r.mandatory === "boolean" ? { mandatory: r.mandatory } : {}),
      ...(Array.isArray(r.supported_efforts)
        ? {
            supported_efforts: r.supported_efforts.filter(
              (v): v is string => typeof v === "string" && Boolean(v.trim())
            ),
          }
        : {}),
    };
  }

  const ownedBy =
    item.owned_by?.trim() ||
    (item.id.includes("/") ? item.id.split("/")[0] : "") ||
    "promo";

  return {
    architecture: {
      input_modalities: inputModalities,
      modality,
      output_modalities: outputModalities,
    },
    contextLength,
    created:
      typeof item.created === "number" &&
      Number.isSafeInteger(item.created) &&
      item.created >= 0
        ? item.created
        : 0,
    description: item.description?.trim() || "",
    id: item.id,
    maxOutputTokens,
    name: item.name?.trim() || item.id,
    ownedBy,
    reasoning,
    supportedParameters,
  };
}

export type DiscoverModelsResult = {
  effectiveBaseUrl: string;
  endpointUrl: string;
  models: DiscoveredOpenAiModel[];
};

/**
 * Interroge l'endpoint `GET {baseUrl}/models` d'une API compatible OpenAI
 * afin de découvrir automatiquement les modèles exposés.
 *
 * Si `baseUrl` ne se termine pas par `/v1` et renvoie HTTP 404, un second
 * essai automatique est effectué sur `{baseUrl}/v1/models`.
 */
export async function discoverOpenAiCompatibleModels(params: {
  apiKey?: string | null;
  baseUrl: string;
  extraHeaders?: Record<string, string>;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
}): Promise<DiscoverModelsResult> {
  const normalizedBase = validatePromoBaseUrl(params.baseUrl);
  const fetchFn = params.fetcher ?? fetch;
  const timeoutSignal = AbortSignal.timeout(15_000);
  const signal = params.signal
    ? AbortSignal.any([params.signal, timeoutSignal])
    : timeoutSignal;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (params.extraHeaders) {
    for (const [key, value] of Object.entries(params.extraHeaders)) {
      if (key.trim().toLowerCase() !== "authorization") {
        headers[key.trim()] = value;
      }
    }
  }
  if (params.apiKey?.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }

  let effectiveBaseUrl = normalizedBase;
  let endpointUrl = `${normalizedBase}/models`;
  let response = await fetchFn(endpointUrl, { headers, method: "GET", signal });

  if (response.status === 404 && !normalizedBase.endsWith("/v1")) {
    await response.body?.cancel().catch(() => undefined);
    const v1Base = `${normalizedBase}/v1`;
    const v1Url = `${v1Base}/models`;
    const retryResponse = await fetchFn(v1Url, {
      headers,
      method: "GET",
      signal,
    });
    if (retryResponse.ok) {
      effectiveBaseUrl = v1Base;
      endpointUrl = v1Url;
      response = retryResponse;
    } else {
      await retryResponse.body?.cancel().catch(() => undefined);
    }
  }

  if (!response.ok) {
    const bodyPreview = await response
      .text()
      .then((txt) => txt.slice(0, 200).trim())
      .catch(() => "");
    throw new Error(
      `Échec de la découverte des modèles sur ${endpointUrl} (HTTP ${response.status}${bodyPreview ? ` : ${bodyPreview}` : ""}).`
    );
  }

  const rawJson: unknown = await response.json();
  const payload = rawModelsPayloadSchema.safeParse(rawJson);
  if (!payload.success) {
    throw new Error(
      `Réponse inattendue de ${endpointUrl} : format OpenAI { data: [...] } attendu.`
    );
  }

  const list = Array.isArray(payload.data) ? payload.data : payload.data.data;
  const seen = new Set<string>();
  const models: DiscoveredOpenAiModel[] = [];

  for (const entry of list) {
    const normalized = normalizeDiscoveredModel(entry);
    if (!normalized) {
      continue;
    }
    const key = normalized.id.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    models.push(normalized);
  }

  models.sort((a, b) =>
    a.id.localeCompare(b.id, "fr", { sensitivity: "base" })
  );

  return {
    effectiveBaseUrl,
    endpointUrl,
    models,
  };
}

export type TestChatCompletionResult = {
  error?: string;
  latencyMs: number;
  modelReturned?: string;
  ok: boolean;
  preview?: string;
  status: number;
};

/**
 * Envoie une requête minimale `POST {baseUrl}/chat/completions` pour vérifier
 * qu'un modèle promotionnel répond bien au format OpenAI avant mise en ligne.
 */
export async function testOpenAiCompatibleChatCompletion(params: {
  apiKey?: string | null;
  baseUrl: string;
  extraHeaders?: Record<string, string>;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  upstreamModelId: string;
}): Promise<TestChatCompletionResult> {
  const normalizedBase = validatePromoBaseUrl(params.baseUrl);
  const fetchFn = params.fetcher ?? fetch;
  const startedAt = Date.now();
  const timeoutSignal = AbortSignal.timeout(25_000);
  const signal = params.signal
    ? AbortSignal.any([params.signal, timeoutSignal])
    : timeoutSignal;

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (params.extraHeaders) {
    for (const [key, value] of Object.entries(params.extraHeaders)) {
      if (key.trim().toLowerCase() !== "authorization") {
        headers[key.trim()] = value;
      }
    }
  }
  if (params.apiKey?.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }

  try {
    const response = await fetchFn(`${normalizedBase}/chat/completions`, {
      body: JSON.stringify({
        max_tokens: 32,
        messages: [
          {
            content: "Réponds uniquement par OK.",
            role: "user",
          },
        ],
        model: params.upstreamModelId,
        stream: false,
      }),
      headers,
      method: "POST",
      signal,
    });
    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      const preview = await response
        .text()
        .then((txt) => txt.slice(0, 240).trim())
        .catch(() => "");
      return {
        error: `HTTP ${response.status}${preview ? ` : ${preview}` : ""}`,
        latencyMs,
        ok: false,
        status: response.status,
      };
    }

    const parsed = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          reasoning?: string | null;
          reasoning_content?: string | null;
        };
      }>;
      model?: string;
    };
    const msg = parsed?.choices?.[0]?.message;
    const text =
      (typeof msg?.content === "string" && msg.content.trim()) ||
      (typeof msg?.reasoning === "string" && msg.reasoning.trim()) ||
      (typeof msg?.reasoning_content === "string" &&
        msg.reasoning_content.trim()) ||
      "";

    return {
      latencyMs,
      modelReturned:
        typeof parsed?.model === "string" ? parsed.model : undefined,
      ok: true,
      preview: text.slice(0, 120) || "(réponse vide)",
      status: response.status,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      latencyMs: Date.now() - startedAt,
      ok: false,
      status: 0,
    };
  }
}
