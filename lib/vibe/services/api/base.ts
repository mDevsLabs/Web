/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — API CORE CLIENT (base.ts)
 * Configuration, cache, requêtes réseau, tokens et relais BFF
 * ============================================================================
 */

import { apiUrl } from "@/lib/client/api-endpoints";
import { AppStorage } from "@/lib/vibe/services/storageAdapter";
import type { Post } from "@/lib/vibe/types/vibe";

/**
 * Racine du relais BFF de l'hôte.
 *
 * Vibe n'appelle PLUS l'API mAI en direct : tout passe par
 * `/api/vibe/**` (`app/(chat)/api/vibe/[...path]/route.ts`), qui lit le
 * cookie de session httpOnly de l'hôte et le relaie en `Authorization`.
 *
 * Pourquoi ce changement : le client ne détenait son jeton que dans
 * `localStorage`, posé par `VibeSessionBridge` — qui n'existe QUE sous
 * `/vibe`. L'onglet « Applications » des paramètres de l'hôte utilise le
 * même client mais vit ailleurs : la requête partait sans authentification
 * et le backend répondait « Service Unavailable. API Key missing. ».
 * Un seul chemin, une seule identité, et le jeton ne quitte plus le
 * navigateur.
 */
export const API_BASE = apiUrl("/api/vibe");

/**
 * Racine de l'API mAI, pour les appels qui NE passent pas par le relais.
 *
 * Deux cas seulement : l'authentification Vibe (`/login`, `/register`,
 * `/verify-*`, `/resend-code`), pilotée par les Server Actions de l'hôte, et
 * la révocation de session (route inexistante côté backend, conservée par
 * prudence). Le flux temps réel, lui, passe par le relais.
 */
/**
 * Tous les endpoints relatifs passent par `/api/vibe/**`, servis
 * directement dans le processus de l'hôte, avec authentification par
 * cookie de session mAI.
 */
// ─────────────────────────────────────────────
// TRADUCTION (DeepL) — langues cibles & types
// ─────────────────────────────────────────────
export interface TranslateResult {
  cached?: boolean;
  detected_language: string;
  provider?: "deepl" | "mai";
  same_language?: boolean;
  success: boolean;
  target_lang?: string;
  translation: string;
}

export type StatsPeriod = "7d" | "30d" | "90d" | "12m";

export interface CreatorSeriesPoint {
  day: string;
  likes: number;
  profile_views: number;
  replies: number;
  reposts: number;
  views: number;
}

export interface CreatorStats {
  best_day?: { day: string; views: number } | null;
  best_publish_day?: { day: string; views: number; posts: number } | null;
  daily: Array<{ day: string; views: number; posts: number }>;
  engagement_rate?: number;
  hourly?: Array<{ hour: number; views: number }>;
  period?: string;
  posts_count: number;
  posts_per_week?: number;
  previous_period?: {
    total_views: number;
    total_likes: number;
    total_reposts: number;
    total_replies: number;
    posts_count: number;
  } | null;
  profile_views?: number;
  series?: CreatorSeriesPoint[];
  sources?: Array<{ source: string; views: number }>;
  top_post: Post | null;
  top_posts?: Array<Post & { engagement?: number }>;
  total_likes: number;
  total_replies: number;
  total_reposts: number;
  total_views: number;
}

export interface PostStats {
  bookmarks: number;
  engagement_rate: number;
  likes: number;
  period?: string;
  reach?: Array<{ day: string; views: number }>;
  reach_7d: Array<{ day: string; views: number }>;
  replies: number;
  reposts: number;
  top_referrers: unknown[];
  views: number;
}

export const TRANSLATION_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: "AR", label: "Arabe" },
  { code: "BG", label: "Bulgare" },
  { code: "CS", label: "Tchèque" },
  { code: "DA", label: "Danois" },
  { code: "DE", label: "Allemand" },
  { code: "EL", label: "Grec" },
  { code: "EN-US", label: "Anglais (États-Unis)" },
  { code: "EN-GB", label: "Anglais (Royaume-Uni)" },
  { code: "ES", label: "Espagnol" },
  { code: "ET", label: "Estonien" },
  { code: "FI", label: "Finnois" },
  { code: "FR", label: "Français" },
  { code: "HE", label: "Hébreu" },
  { code: "HU", label: "Hongrois" },
  { code: "ID", label: "Indonésien" },
  { code: "IT", label: "Italien" },
  { code: "JA", label: "Japonais" },
  { code: "KO", label: "Coréen" },
  { code: "LT", label: "Lituanien" },
  { code: "LV", label: "Letton" },
  { code: "NB", label: "Norvégien" },
  { code: "NL", label: "Néerlandais" },
  { code: "PL", label: "Polonais" },
  { code: "PT-BR", label: "Portugais (Brésil)" },
  { code: "PT-PT", label: "Portugais (Portugal)" },
  { code: "RO", label: "Roumain" },
  { code: "RU", label: "Russe" },
  { code: "SK", label: "Slovaque" },
  { code: "SL", label: "Slovène" },
  { code: "SV", label: "Suédois" },
  { code: "TR", label: "Turc" },
  { code: "UK", label: "Ukrainien" },
  { code: "VI", label: "Vietnamien" },
  { code: "ZH", label: "Chinois" },
];

export function browserToDeepLCode(tag: string): string {
  const lower = String(tag || "")
    .trim()
    .toLowerCase();
  if (!lower) return "EN-US";
  const region = (lower.split("-")[1] || "").toUpperCase();
  const base = lower.slice(0, 2);
  if (base === "en") return region === "GB" ? "EN-GB" : "EN-US";
  if (base === "pt") return region === "BR" ? "PT-BR" : "PT-PT";
  const generic = TRANSLATION_LANGUAGES.find(
    (l) => l.code.toLowerCase() === base
  );
  return generic ? generic.code : "EN-US";
}

const GET_CACHE_TTL = 15_000;
const GET_CACHE_MAX_ENTRIES = 200;
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 120_000;
const OFFLINE_FEED_KEYS = [
  "vibe_offline_feed_for_you",
  "vibe_offline_feed_stream",
  "vibe_offline_feed_trending",
] as const;

interface CacheEntry {
  data: any;
  ts: number;
}

function setBoundedCacheEntry(
  cache: Map<string, CacheEntry>,
  key: string,
  entry: CacheEntry
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, entry);
  while (cache.size > GET_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function buildFetchSignal(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number
): { cleanup: () => void; signal: AbortSignal } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException("Délai d'attente de la requête dépassé.", "TimeoutError")
    );
  }, timeoutMs);
  const onAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener("abort", onAbort, { once: true });
    }
  }
  return {
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onAbort);
    },
    signal: controller.signal,
  };
}

async function parseTolerantJsonResponse<T>(response: Response): Promise<T> {
  if (response.status === 204 || response.status === 205) {
    return {} as T;
  }
  const text = await response.text();
  if (!text.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export class ApiServiceCore {
  protected static readonly cache = new Map<string, CacheEntry>();
  protected static readonly inflight = new Map<string, Promise<any>>();
  public static cacheGeneration = 0;
  public static sessionGeneration = 0;

  public static cacheGet<T>(
    endpoint: string,
    ttlMs: number = GET_CACHE_TTL
  ): Promise<T> | null {
    const hit = ApiServiceCore.cache.get(endpoint);
    if (hit && Date.now() - hit.ts < ttlMs)
      return Promise.resolve(hit.data as T);
    return null;
  }

  public static async cachedRequest<T>(
    endpoint: string,
    ttlMs: number = GET_CACHE_TTL
  ): Promise<T> {
    const cached = ApiServiceCore.cacheGet<T>(endpoint, ttlMs);
    if (cached) return cached;

    const pending = ApiServiceCore.inflight.get(endpoint);
    if (pending) return pending as Promise<T>;

    const generation = ApiServiceCore.cacheGeneration;
    const p: Promise<T> = ApiServiceCore.request<T>(endpoint)
      .then((data) => {
        if (generation === ApiServiceCore.cacheGeneration) {
          setBoundedCacheEntry(ApiServiceCore.cache, endpoint, {
            data,
            ts: Date.now(),
          });
        }
        return data;
      })
      .finally(() => {
        if (ApiServiceCore.inflight.get(endpoint) === p)
          ApiServiceCore.inflight.delete(endpoint);
      });

    ApiServiceCore.inflight.set(endpoint, p);
    return p;
  }

  public static clearCache(): void {
    ApiServiceCore.cacheGeneration += 1;
    ApiServiceCore.cache.clear();
    ApiServiceCore.inflight.clear();
  }

  public static invalidateCache(prefix?: string): void {
    if (!prefix) {
      ApiServiceCore.clearCache();
      return;
    }

    ApiServiceCore.cacheGeneration += 1;
    for (const key of Array.from(ApiServiceCore.cache.keys())) {
      if (key.includes(prefix)) ApiServiceCore.cache.delete(key);
    }
    for (const key of Array.from(ApiServiceCore.inflight.keys())) {
      if (key.includes(prefix)) ApiServiceCore.inflight.delete(key);
    }
  }

  public static clearOfflineData(): void {
    for (const key of OFFLINE_FEED_KEYS) AppStorage.removeItem(key);
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith("vibe_offline_")) AppStorage.removeItem(key);
        }
      }
    } catch {}
  }

  public static seedCache(endpoint: string, data: unknown): void {
    setBoundedCacheEntry(ApiServiceCore.cache, endpoint, {
      data,
      ts: Date.now(),
    });
  }

  public static feedEndpoint(
    type: "for_you" | "stream" | "trending",
    tag?: string,
    cursor?: string
  ): string {
    const queryParams = new URLSearchParams({ type });
    if (tag) queryParams.append("tag", tag);
    if (cursor) queryParams.append("cursor", cursor);
    return `/v1/feed?${queryParams.toString()}`;
  }

  public static profileEndpoint(username: string): string {
    const cleanUser = username.trim().replace(/^@/, "");
    return `/v1/profiles/${encodeURIComponent(cleanUser)}`;
  }

  public static prefetchProfiles(
    posts: Array<{ username?: string; author_id?: string }>
  ): void {
    const usernames = Array.from(
      new Set(
        posts.map((p) => p.username).filter((u): u is string => Boolean(u))
      )
    ).slice(0, 8);
    for (const u of usernames) ApiServiceCore.prefetchProfile(u);
  }

  public static prefetchProfile(username: string): void {
    const endpoint = ApiServiceCore.profileEndpoint(username);
    ApiServiceCore.cachedRequest(endpoint, 60_000).catch(() => {});
  }

  /**
   * Purge l'état de session côté client.
   *
   * Il n'y a PLUS de jeton dans `AppStorage` : le cookie httpOnly de l'hôte
   * est la seule identité, et le relais BFF le pose en `Authorization`. Toute
   * valeur `vibe_jwt_token` héritée est retirée par
   * `purgeLegacyAuthStorage()` au montage.
   */
  public static removeToken(): void {
    ApiServiceCore.sessionGeneration += 1;
    ApiServiceCore.clearCache();
    AppStorage.removeItem("vibe_jwt_token");
    AppStorage.removeItem("vibe_user_data");
    ApiServiceCore.clearOfflineData();
  }

  public static async revokeSession(): Promise<void> {
    // Plus rien à révoquer côté Vibe : la session est le cookie httpOnly de
    // l'hôte, effacé par sa propre Server Action de déconnexion. `removeToken()`
    // purge le cache et l'état local.
  }

  public static resolveTargetLanguage(): string {
    const stored = String(AppStorage.getItem("vibe_ui_language") || "")
      .trim()
      .toUpperCase();
    if (stored && TRANSLATION_LANGUAGES.some((l) => l.code === stored))
      return stored;
    return browserToDeepLCode(
      typeof navigator === "undefined" ? "" : navigator.language
    );
  }

  public static setUiLanguageMirror(lang: string): void {
    AppStorage.setItem("vibe_ui_language", lang);
  }

  public static shouldRetryVibeAlias(error: any): boolean {
    return error?.status === 404 || error?.status === 405;
  }

  /**
   * URL effective d'un endpoint.
   *
   * Les routes `/v1/…` passent par le relais BFF (`/api/vibe/…`), qui pose
   * l'authentification à partir du cookie de session. Les routes
   * d'authentification Vibe vont en accès direct à l'API mAI.
   */
  public static resolveUrl(endpoint: string): string {
    if (endpoint.startsWith("http")) {
      return endpoint;
    }
    // `/v1/xxx` → `/api/vibe/xxx`. Le préfixe `/v1` est retiré : la route
    // locale le rétablit, et le garder produirait `/api/vibe/v1/xxx`.
    const suffix = endpoint.startsWith("/v1/")
      ? endpoint.slice("/v1".length)
      : endpoint;
    return `${API_BASE}${suffix}`;
  }

  public static async executeRequest<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...((options.headers as Record<string, string>) || {}),
    };

    // Tous les appels relatifs passent par le relais BFF : le cookie de
    // session de l'hôte fait foi et le relais pose lui-même `Authorization`.
    // Le navigateur n'a plus aucun jeton à présenter — poser un en-tête ici
    // écraserait l'identité du relais par un ancien jeton de session.
    delete headers.Authorization;

    const url = ApiServiceCore.resolveUrl(endpoint);
    const method = (options.method || "GET").toUpperCase();
    const isReadRequest = method === "GET" || method === "HEAD";

    // Le relais `/api/vibe/**` est le seul chemin d'accès à l'API Vibe.
    // BUG-41 : timeout par défaut + parse tolérant (204/corps vide) +
    // invalidation systématique du cache en finally pour les mutations.
    const { cleanup, signal } = buildFetchSignal(
      options.signal,
      DEFAULT_REQUEST_TIMEOUT_MS
    );
    let mutationCompleted = false;
    try {
      const response = await fetch(url, {
        ...options,
        credentials: "same-origin",
        headers,
        signal,
      });

      if (!response.ok) {
        const errJson =
          (await parseTolerantJsonResponse<Record<string, any>>(response)) ||
          {};
        // Le backend Vibe (comme l'hôte) répond `{ code, error }`, tandis que
        // les erreurs normalisées de l'hôte portent `{ code, message }`.
        // Lire les deux évite l'écran « Erreur (500) » qui masquait la cause.
        const message =
          (typeof errJson.error === "string" && errJson.error) ||
          (typeof errJson.message === "string" && errJson.message) ||
          `Erreur (${response.status})`;
        const err = new Error(message) as any;
        err.status = response.status;
        if (errJson.code) err.code = errJson.code;
        err.body = errJson;
        throw err;
      }

      mutationCompleted = !isReadRequest;

      const SKIP_LOG_PATTERNS = [
        "/usage/log",
        "/log-usage",
        "/v1/log-usage",
        "/like",
        "/repost",
        "/bookmark",
        "/notifications/read",
        "/models",
      ];
      const isViewEvent = /\/view\/?(?:\?|$)/.test(endpoint);
      const shouldLog =
        !isReadRequest &&
        !isViewEvent &&
        !SKIP_LOG_PATTERNS.some((p) => endpoint.includes(p));

      const json = (await parseTolerantJsonResponse<any>(response)) as any;

      if (shouldLog) {
        const actualTokens =
          typeof json?.tokensUsed === "number"
            ? json.tokensUsed
            : typeof json?.usage?.total_tokens === "number"
              ? json.usage.total_tokens
              : typeof json?.tokens === "number"
                ? json.tokens
                : 10;
        const inputTokens =
          typeof json?.inputTokens === "number"
            ? json.inputTokens
            : json?.usage?.prompt_tokens;
        const outputTokens =
          typeof json?.outputTokens === "number"
            ? json.outputTokens
            : json?.usage?.completion_tokens;
        ApiServiceCore.logUsage(endpoint, actualTokens, {
          inputTokens,
          outputTokens,
        }).catch(() => {});
      }

      return json as T;
    } finally {
      cleanup();
      if (mutationCompleted) {
        ApiServiceCore.invalidateCache();
      }
    }
  }

  public static async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    // Le repli d'alias (`/v1/…` → `/api/vibe/…`) a disparu : le relais BFF
    // EST désormais le chemin normal, et le backend expose déjà les deux
    // alias (`/v1/…` et `/api/vibe/…`). `request` n'est plus qu'un alias de
    // `executeRequest` — il reste pour la compatibilité de la surface
    // publique du client.
    return await ApiServiceCore.executeRequest<T>(endpoint, options);
  }

  public static async uploadWithFallback<T>(
    primaryEndpoint: string,
    fallbackEndpoint: string,
    field: string,
    file: File,
    errorMessage: string
  ): Promise<T> {
    const send = async (endpoint: string): Promise<Response> => {
      const formData = new FormData();
      formData.append(field, file);
      const headers: Record<string, string> = { Accept: "application/json" };
      const { cleanup, signal } = buildFetchSignal(
        undefined,
        DEFAULT_UPLOAD_TIMEOUT_MS
      );
      try {
        return await fetch(ApiServiceCore.resolveUrl(endpoint), {
          body: formData,
          credentials: "same-origin",
          headers,
          method: "POST",
          signal,
        });
      } finally {
        cleanup();
      }
    };

    const toError = async (response: Response): Promise<any> => {
      const body = (await response.json().catch(() => ({}))) || {};
      const error = new Error(body.error || errorMessage) as any;
      error.status = response.status;
      error.body = body;
      return error;
    };

    const sessionGeneration = ApiServiceCore.sessionGeneration;
    let response: Response = await send(primaryEndpoint);

    if (!response.ok) {
      const error = await toError(response);
      if (
        !ApiServiceCore.shouldRetryVibeAlias(error) ||
        sessionGeneration !== ApiServiceCore.sessionGeneration
      )
        throw error;
      response = await send(fallbackEndpoint);
      if (!response.ok) throw await toError(response);
    }

    return response.json() as Promise<T>;
  }

  public static async logUsage(
    endpoint: string,
    tokens = 10,
    details?: { inputTokens?: number; outputTokens?: number }
  ): Promise<void> {
    // BUG-67 : un seul appel vers l'endpoint réellement enregistré côté serveur
    // (`/v1/usage/log`). L'ancien second POST vers `/v1/log-usage` générait un
    // 404 systématique à chaque mutation.
    const { cleanup, signal } = buildFetchSignal(
      undefined,
      DEFAULT_REQUEST_TIMEOUT_MS
    );
    try {
      const res = await fetch(ApiServiceCore.resolveUrl("/v1/usage/log"), {
        body: JSON.stringify({
          action_type: "api_query",
          endpoint,
          inputTokens: details?.inputTokens,
          outputTokens: details?.outputTokens,
          tokens,
          tokensUsed: tokens,
        }),
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        method: "POST",
        signal,
      });
      if (!res.ok) {
        console.warn(`[Vibe logUsage] HTTP ${res.status} pour ${endpoint}`);
      }
    } catch (error) {
      console.warn("[Vibe logUsage] Échec envoi usage:", error);
    } finally {
      cleanup();
    }
  }
}
