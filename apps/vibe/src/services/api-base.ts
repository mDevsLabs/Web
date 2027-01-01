/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — API CLIENT (src/services/api.ts)
 * Relays API calls through Next.js (`/api/vibe`) with same-origin credentials
 * ============================================================================
 */

import type {
  Post,
  Profile,
  Comment,
  DirectMessage,
  DMConversation,
  NotificationItem,
  MAIQuotas,
  MAIConversationSummary,
  MaiToolCall,
  UserSettings,
  User,
  VibeBook,
  VibeBookMember,
  VibeBookPost,
  BookComment,
  ProfileListUser,
  Poll,
  UnifiedSearchResult,
  ServerDraft,
  Story,
  StoryAuthor,
  StoryQuota,
  StorySticker,
  StoryViewer,
} from '../types/vibe';
import { AppStorage } from './storageAdapter';

export const API_BASE =
  (import.meta as any).env?.VITE_API_URL ||
  (import.meta as any).env?.VITE_API_BASE ||
  '';

// ─────────────────────────────────────────────
// TRADUCTION (DeepL) — langues cibles & résolution de la langue utilisateur
// ─────────────────────────────────────────────
/** Résultat de POST /v1/translate (DeepL, repli mAI côté serveur). */
export interface TranslateResult {
  success: boolean;
  detected_language: string;
  translation: string;
  target_lang?: string;
  /** Moteur réellement utilisé : 'deepl' ou 'mai' (repli). */
  provider?: 'deepl' | 'mai';
  /** true si le contenu source est déjà dans la langue cible. */
  same_language?: boolean;
  cached?: boolean;
}

/** Périodes supportées par les endpoints stats (?period=). */
export type StatsPeriod = '7d' | '30d' | '90d' | '12m';

/** Point quotidien d'une série stats créateur. */
export interface CreatorSeriesPoint {
  day: string;
  views: number;
  likes: number;
  reposts: number;
  replies: number;
  profile_views: number;
}

/** Statistiques créateur agrégées (champs historiques + séries à période). */
export interface CreatorStats {
  total_views: number;
  total_likes: number;
  total_reposts: number;
  total_replies: number;
  posts_count: number;
  top_post: Post | null;
  daily: Array<{ day: string; views: number; posts: number }>;
  period?: string;
  series?: CreatorSeriesPoint[];
  sources?: Array<{ source: string; views: number }>;
  profile_views?: number;
  /** Période précédente (comparaison de croissance). */
  previous_period?: { total_views: number; total_likes: number; total_reposts: number; total_replies: number; posts_count: number } | null;
  /** Jour le plus vu (événement vues) de la période. */
  best_day?: { day: string; views: number } | null;
  /** Jour de publication le plus performant. */
  best_publish_day?: { day: string; views: number; posts: number } | null;
  /** Répartition horaire des vues (0-23). */
  hourly?: Array<{ hour: number; views: number }>;
  /** Top 5 des publications les plus engageantes. */
  top_posts?: Array<Post & { engagement?: number }>;
  /** Taux d'engagement global (%). */
  engagement_rate?: number;
  /** Fréquence de publication (posts/semaine). */
  posts_per_week?: number;
}

/** Statistiques d'un post (auteur uniquement). */
export interface PostStats {
  views: number;
  likes: number;
  reposts: number;
  replies: number;
  bookmarks: number;
  engagement_rate: number;
  period?: string;
  reach_7d: Array<{ day: string; views: number }>;
  reach?: Array<{ day: string; views: number }>;
  top_referrers: unknown[];
}

/** Langues cibles supportées par DeepL (libellés français). */
export const TRANSLATION_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'AR', label: 'Arabe' },
  { code: 'BG', label: 'Bulgare' },
  { code: 'CS', label: 'Tchèque' },
  { code: 'DA', label: 'Danois' },
  { code: 'DE', label: 'Allemand' },
  { code: 'EL', label: 'Grec' },
  { code: 'EN-US', label: 'Anglais (États-Unis)' },
  { code: 'EN-GB', label: 'Anglais (Royaume-Uni)' },
  { code: 'ES', label: 'Espagnol' },
  { code: 'ET', label: 'Estonien' },
  { code: 'FI', label: 'Finnois' },
  { code: 'FR', label: 'Français' },
  { code: 'HE', label: 'Hébreu' },
  { code: 'HU', label: 'Hongrois' },
  { code: 'ID', label: 'Indonésien' },
  { code: 'IT', label: 'Italien' },
  { code: 'JA', label: 'Japonais' },
  { code: 'KO', label: 'Coréen' },
  { code: 'LT', label: 'Lituanien' },
  { code: 'LV', label: 'Letton' },
  { code: 'NB', label: 'Norvégien' },
  { code: 'NL', label: 'Néerlandais' },
  { code: 'PL', label: 'Polonais' },
  { code: 'PT-BR', label: 'Portugais (Brésil)' },
  { code: 'PT-PT', label: 'Portugais (Portugal)' },
  { code: 'RO', label: 'Roumain' },
  { code: 'RU', label: 'Russe' },
  { code: 'SK', label: 'Slovaque' },
  { code: 'SL', label: 'Slovène' },
  { code: 'SV', label: 'Suédois' },
  { code: 'TR', label: 'Turc' },
  { code: 'UK', label: 'Ukrainien' },
  { code: 'VI', label: 'Vietnamien' },
  { code: 'ZH', label: 'Chinois' },
];

/** Convertit une langue de navigateur (« fr-FR ») en code DeepL (« FR »). */
export function browserToDeepLCode(tag: string): string {
  const lower = String(tag || '').trim().toLowerCase();
  if (!lower) return 'EN-US';
  const region = (lower.split('-')[1] || '').toUpperCase();
  const base = lower.slice(0, 2);
  if (base === 'en') return region === 'GB' ? 'EN-GB' : 'EN-US';
  if (base === 'pt') return region === 'BR' ? 'PT-BR' : 'PT-PT';
  const generic = TRANSLATION_LANGUAGES.find((l) => l.code.toLowerCase() === base);
  return generic ? generic.code : 'EN-US';
}

// ─────────────────────────────────────────────
// CACHE GET (TTL court) + dédoublonnage des requêtes en vol.
// Réduit fortement les latences perçues (feed, profils, DMs…).
// Toute écriture invalide le cache pour rester cohérent.
// ─────────────────────────────────────────────
const GET_CACHE_TTL = 15000;
const GET_CACHE_MAX_ENTRIES = 200;
const DEFAULT_REQUEST_TIMEOUT_MS = 20000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 120000;
const OFFLINE_FEED_KEYS = [
  'vibe_offline_feed_for_you',
  'vibe_offline_feed_stream',
  'vibe_offline_feed_trending',
] as const;

interface CacheEntry { data: any; ts: number }

function setBoundedCacheEntry(cache: Map<string, CacheEntry>, key: string, entry: CacheEntry): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, entry);
  while (cache.size > GET_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function buildFetchSignal(callerSignal: AbortSignal | null | undefined, timeoutMs: number): { cleanup: () => void; signal: AbortSignal } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("Délai d'attente de la requête dépassé.", 'TimeoutError'));
  }, timeoutMs);
  const onAbort = () => controller.abort(callerSignal?.reason);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason);
    else callerSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onAbort);
    },
    signal: controller.signal,
  };
}

async function parseTolerantJsonResponse<T>(response: Response): Promise<T> {
  if (response.status === 204 || response.status === 205) return {} as T;
  const text = await response.text();
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}


export class ApiServiceBase {
  protected static cache = new Map<string, CacheEntry>();
  protected static inflight = new Map<string, Promise<any>>();
  // Une réponse déjà partie en vol ne doit pas repeupler le cache après une purge.
  protected static cacheGeneration = 0;
  protected static sessionGeneration = 0;

  protected static cacheGet<T>(endpoint: string, ttlMs: number = GET_CACHE_TTL): Promise<T> | null {
    const hit = this.cache.get(endpoint);
    if (hit && Date.now() - hit.ts < ttlMs) return Promise.resolve(hit.data as T);
    return null;
  }

  protected static async cachedRequest<T>(endpoint: string, ttlMs: number = GET_CACHE_TTL): Promise<T> {
    const cached = this.cacheGet<T>(endpoint, ttlMs);
    if (cached) return cached;

    const pending = this.inflight.get(endpoint);
    if (pending) return pending as Promise<T>;

    const generation = this.cacheGeneration;
    const p: Promise<T> = this.request<T>(endpoint)
      .then((data) => {
        if (generation === this.cacheGeneration) {
          setBoundedCacheEntry(this.cache, endpoint, { data, ts: Date.now() });
        }
        return data;
      })
      .finally(() => {
        // Ne pas supprimer une requête plus récente lancée après une invalidation.
        if (this.inflight.get(endpoint) === p) this.inflight.delete(endpoint);
      });

    this.inflight.set(endpoint, p);
    return p;
  }

  /**
   * Purge complète du cache mémoire, y compris les dédoublonnages en vol.
   * Les réponses déjà lancées ne peuvent plus réinjecter leurs données.
   * TEST: invalider puis résoudre une promesse GET ne doit pas recréer une entrée.
   */
  public static clearCache(): void {
    this.cacheGeneration += 1;
    this.cache.clear();
    this.inflight.clear();
  }

  /** Invalide tout ou partie du cache GET (préfixe d'endpoint, ex. '/v1/dms'). */
  public static invalidateCache(prefix?: string) {
    if (!prefix) {
      this.clearCache();
      return;
    }

    this.cacheGeneration += 1;
    for (const key of Array.from(this.cache.keys())) {
      if (key.includes(prefix)) this.cache.delete(key);
    }
    for (const key of Array.from(this.inflight.keys())) {
      if (key.includes(prefix)) this.inflight.delete(key);
    }
  }

  /** Supprime les seuls snapshots explicitement enregistrés pour le mode hors-ligne. */
  public static clearOfflineData(): void {
    for (const key of OFFLINE_FEED_KEYS) AppStorage.removeItem(key);
    // Couvre aussi une clé offline future, sans toucher aux préférences de thème
    // ou aux brouillons explicitement gérés par une autre couche.
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith('vibe_offline_')) AppStorage.removeItem(key);
        }
      }
    } catch {}
  }

  /** Précharge les profils auteurs d'un flux pour un affichage instantané des pages profil. */
  public static prefetchProfiles(posts: Array<{ username?: string; author_id?: string }>): void {
    const usernames = Array.from(
      new Set(posts.map((p) => p.username).filter((u): u is string => Boolean(u)))
    ).slice(0, 8);
    for (const u of usernames) this.prefetchProfile(u);
  }

  /** Précharge en arrière-plan le profil + ses posts (sans bloquer l'UI). */
  public static prefetchProfile(username: string): void {
    const cleanUser = username.trim().replace(/^@/, '');
    const endpoint = `/v1/profiles/${encodeURIComponent(cleanUser)}`;
    this.cachedRequest(endpoint, 60000).catch(() => {});
  }
  /**
   * Purge l'état de session côté client.
   *
   * Aucun jeton JWT n'est stocké dans `localStorage` / `AppStorage` :
   * l'authentification passe par cookie `HttpOnly` (relais BFF).
   */
  public static removeToken() {
    // Une déconnexion est une frontière de session : ni cache mémoire, ni snapshot
    // hors-ligne, ni réponse GET déjà en vol ne doit conserver l'identité précédente.
    this.sessionGeneration += 1;
    this.clearCache();
    AppStorage.removeItem('vibe_jwt_token');
    AppStorage.removeItem('vibe_user_data');
    this.clearOfflineData();
  }

  /** Révoque la session courante côté serveur sans bloquer la fermeture locale. */
  public static async revokeSession(): Promise<void> {
    try {
      await fetch(`${API_BASE}/v1/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      });
    } catch {
      // La purge locale reste prioritaire même si le réseau est indisponible.
    }
  }

  /** Langue cible de traduction : réglage utilisateur (miroir local), sinon langue du navigateur. */
  public static resolveTargetLanguage(): string {
    const stored = String(AppStorage.getItem('vibe_ui_language') || '').trim().toUpperCase();
    if (stored && TRANSLATION_LANGUAGES.some((l) => l.code === stored)) return stored;
    return browserToDeepLCode(typeof navigator !== 'undefined' ? navigator.language : '');
  }

  /** Miroir local de la langue de traduction (évite un appel settings à chaque traduction). */
  public static setUiLanguageMirror(lang: string) {
    AppStorage.setItem('vibe_ui_language', lang);
  }

  /**
   * `/api/vibe/...` est l'alias de routage historique de `/v1/...`.
   * 404/405 prouvent que la route primaire n'existe pas ; aucun autre statut ne
   * doit déclencher une seconde écriture (401/403/429/5xx/réseau compris).
   * TEST: primary=404|405 => un alias ; primary=autre erreur/network => un seul fetch.
   */
  protected static shouldRetryVibeAlias(error: any): boolean {
    return error?.status === 404 || error?.status === 405;
  }

  protected static toVibeAliasEndpoint(endpoint: string): string | null {
    if (typeof endpoint !== 'string' || (endpoint !== '/v1' && !endpoint.startsWith('/v1/'))) return null;
    return `/api/vibe${endpoint.slice('/v1'.length)}`;
  }

  /** Un seul essai réseau/HTTP. La politique d'alias est centralisée dans request(). */
  protected static async executeRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    delete headers['Authorization'];

    let url: string;
    if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
      // SEC-31 : toute URL absolue avec credentials exige HTTPS et une origine autorisée.
      const parsed = new URL(endpoint);
      const baseOrigin = new URL(API_BASE, typeof window !== 'undefined' ? window.location.origin : 'https://mai-officiel.vercel.app').origin;
      const allowedOrigins = new Set([baseOrigin, 'https://mai-officiel.vercel.app']);
      if (parsed.protocol !== 'https:' || !allowedOrigins.has(parsed.origin)) {
        throw new Error(`Origine refusée pour une requête authentifiée (${parsed.origin}).`);
      }
      url = parsed.href;
    } else {
      url = `${API_BASE}${endpoint}`;
    }
    const method = (options.method || 'GET').toUpperCase();
    const isReadRequest = method === 'GET' || method === 'HEAD';
    // BUG-41 : timeout par défaut + parse tolérant (204/corps vide) +
    // invalidation systématique du cache en finally pour les mutations.
    const { cleanup, signal } = buildFetchSignal(options.signal, DEFAULT_REQUEST_TIMEOUT_MS);
    let mutationCompleted = false;
    try {
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        headers,
        signal,
      });

      if (!response.ok) {
        const errJson = (await parseTolerantJsonResponse<Record<string, any>>(response)) || {};
        const err = new Error(errJson.error || `Erreur (${response.status})`) as any;
        err.status = response.status;
        // Code machine optionnel renvoyé par le backend (ex. 'PIN_LIMIT')
        if (errJson.code) err.code = errJson.code;
        err.body = errJson;
        throw err;
      }

      mutationCompleted = !isReadRequest;

      // Les GET sont déjà couverts par !isReadRequest. Exclure aussi les trackers
      // de vue POST : une visite simple ne doit pas créer elle-même un usage API.
      // TEST: viewPost/trackProfileView => aucun POST /v1/usage/log.
      const SKIP_LOG_PATTERNS = ['/usage/log', '/log-usage', '/v1/log-usage', '/like', '/repost', '/bookmark', '/notifications/read', '/models'];
      const isViewEvent = /\/view\/?(?:\?|$)/.test(endpoint);
      const shouldLog = !isReadRequest && !isViewEvent && !SKIP_LOG_PATTERNS.some(p => endpoint.includes(p));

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
        this.logUsage(endpoint, actualTokens, {
          inputTokens,
          outputTokens,
        }).catch(() => {});
      }

      return json as T;
    } finally {
      cleanup();
      if (mutationCompleted) {
        this.invalidateCache();
      }
    }
  }

  protected static async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const aliasEndpoint = this.toVibeAliasEndpoint(endpoint);
    const sessionGeneration = this.sessionGeneration;
    try {
      return await this.executeRequest<T>(endpoint, options);
    } catch (error) {
      // Si la session a changé entre les deux essais, ne jamais porter une
      // mutation vers le compte suivant.
      if (sessionGeneration !== this.sessionGeneration) throw error;
      if (!aliasEndpoint || !this.shouldRetryVibeAlias(error)) throw error;
      return this.executeRequest<T>(aliasEndpoint, options);
    }
  }

  public static async logUsage(
    endpoint: string,
    tokens: number = 10,
    details?: { inputTokens?: number; outputTokens?: number }
  ): Promise<void> {
    // BUG-67 : un seul appel vers l'endpoint réel `/v1/usage/log`.
    const { cleanup, signal } = buildFetchSignal(undefined, DEFAULT_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE}/v1/usage/log`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action_type: 'api_query',
          endpoint,
          inputTokens: details?.inputTokens,
          outputTokens: details?.outputTokens,
          tokens,
          tokensUsed: tokens,
        }),
        signal,
      });
      if (!res.ok) {
        console.warn(`[Vibe logUsage] HTTP ${res.status} pour ${endpoint}`);
      }
    } catch (error) {
      console.warn('[Vibe logUsage] Échec envoi usage:', error);
    } finally {
      cleanup();
    }
  }

  /**
   * Upload séparé de request() afin de laisser le navigateur gérer le boundary
   * multipart. Chaque fetch construit son propre FormData : un FormData déjà
   * consommé par le premier essai ne doit jamais être renvoyé au fallback.
   * TEST: primary 404/405 => deux instances FormData ; 401/429/500/réseau => une seule.
   */
  protected static async uploadWithFallback<T>(
    primaryEndpoint: string,
    fallbackEndpoint: string,
    field: string,
    file: File,
    errorMessage: string
  ): Promise<T> {
    const send = async (endpoint: string): Promise<Response> => {
      const formData = new FormData();
      formData.append(field, file);
      const headers: Record<string, string> = { Accept: 'application/json' };
      const { cleanup, signal } = buildFetchSignal(undefined, DEFAULT_UPLOAD_TIMEOUT_MS);
      try {
        // Une exception réseau est propagée telle quelle : aucune écriture n'est rejouée.
        return await fetch(`${API_BASE}${endpoint}`, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: formData,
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

    const sessionGeneration = this.sessionGeneration;
    let response: Response = await send(primaryEndpoint);

    if (!response.ok) {
      const error = await toError(response);
      if (!this.shouldRetryVibeAlias(error) || sessionGeneration !== this.sessionGeneration) throw error;
      // send() recrée le FormData et relit le jeton courant.
      response = await send(fallbackEndpoint);
      if (!response.ok) throw await toError(response);
    }

    return response.json() as Promise<T>;
  }

  // ─────────────────────────────────────────────
  // AUTHENTICATION & CURRENT USER
  // ─────────────────────────────────────────────
  public static async register(email: string, username: string, password: string) {
    return this.request<{ success: boolean; email: string; status: string }>('/register', {
      method: 'POST',
      body: JSON.stringify({ email, username, password }),
    });
  }

  public static async verifyRegister(email: string, username: string, password: string, code: string) {
    return this.request<{ success: boolean; tier: string }>('/verify-register', {
      method: 'POST',
      body: JSON.stringify({ email, username, password, code }),
    });
  }

  public static async login(identifier: string, password: string) {
    return this.request<{ success: boolean; email: string; status: string }>('/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
  }

  public static async verifyLogin(email: string, code: string) {
    return this.request<{ success: boolean; tier: string }>('/verify-login', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    });
  }

  public static async resendCode(email: string, action: string = 'login') {
    return this.request<{ success: boolean; error?: string }>('/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email, action }),
    });
  }

  public static async getCurrentUser(): Promise<{ user: User; profile: Profile; quotas: MAIQuotas }> {
    return this.request<{ user: User; profile: Profile; quotas: MAIQuotas }>('/v1/me');
  }

  public static async getSuggestedUsers(): Promise<{ users: Array<{ id: string | number; username: string; display_name?: string; avatar_url?: string; bio?: string }> }> {
    return this.request('/v1/users/suggested');
  }

  // ─────────────────────────────────────────────
  // FEEDS & POSTS & TRENDS
  // ─────────────────────────────────────────────
  public static async getFeed(type: 'for_you' | 'stream' | 'trending' = 'for_you', tag?: string, cursor?: string): Promise<{ posts: Post[]; mode: string; title: string; nextCursor?: string | null }> {
    const queryParams = new URLSearchParams({ type });
    if (tag) queryParams.append('tag', tag);
    if (cursor) queryParams.append('cursor', cursor);
    const sessionGeneration = this.sessionGeneration;
    const cacheGeneration = this.cacheGeneration;

    try {
      const res = await this.request<{ posts: Post[]; mode: string; title: string; nextCursor?: string | null }>(`/v1/feed?${queryParams.toString()}`);

      // Ne pas recréer un snapshot après un logout ou une écriture survenu pendant le fetch.
      if (!cursor && !tag && res?.posts && res.posts.length > 0 && sessionGeneration === this.sessionGeneration && cacheGeneration === this.cacheGeneration) {
        AppStorage.setJSON(`vibe_offline_feed_${type}`, res);
      }
      return res;
    } catch (networkErr) {
      // Fallback gracieux en mode hors-ligne : récupérer le dernier flux en cache local.
      const cached = sessionGeneration === this.sessionGeneration && cacheGeneration === this.cacheGeneration
        ? AppStorage.getJSON<{ posts: Post[]; mode: string; title: string } | null>(`vibe_offline_feed_${type}`, null)
        : null;
      if (cached && cached.posts && cached.posts.length > 0) {
        return {
          ...cached,
          title: `${cached.title || 'Flux'} (Hors-ligne)`,
          nextCursor: null,
        };
      }
      throw networkErr;
    }
  }

  public static async getTrends(): Promise<{ success: boolean; trends: Array<{ tag: string; category?: string; posts: string; post_count?: number }> }> {
    try {
      return await this.cachedRequest('/v1/trends', 60000);
    } catch {
      // Aucun fallback statique — retourner une liste vide si le backend est inaccessible
      return { success: false, trends: [] };
    }
  }

  /** Top Vibe — meilleures publications des N derniers jours (Explorer). */
  public static async getTopPosts(limit: number = 5, days: number = 30): Promise<{ success: boolean; posts: Post[] }> {
    const qs = `?limit=${limit}&days=${days}`;
    try {
      return await this.cachedRequest(`/v1/posts/top${qs}`, 60000);
    } catch {
      return { success: false, posts: [] };
    }
  }

  /** Top Vibers — comptes les plus suivis (Explorer). */
  public static async getTopVibers(limit: number = 5): Promise<{ users: Array<{ id: number; username: string; display_name?: string; avatar_url?: string; is_verified?: boolean; followers_count?: number; bio?: string; is_following?: boolean }> }> {
    const qs = `?limit=${limit}`;
    try {
      return await this.cachedRequest(`/v1/users/top${qs}`, 60000);
    } catch {
      return { users: [] };
    }
  }

  public static async searchUsers(q: string): Promise<{ users: Array<{ id: number; username: string; display_name?: string; avatar_url?: string; is_verified?: boolean; followers_count?: number }> }> {
    try {
      return await this.request(`/v1/search/users?q=${encodeURIComponent(q)}`);
    } catch (error: any) {
      // Le troisième endpoint est une ancienne route métier, pas l'alias /api/vibe.
      // On ne l'essaie que si les deux routes de recherche ont réellement disparu.
      if (!this.shouldRetryVibeAlias(error)) return { users: [] };
      try {
        return await this.request(`/v1/dms/users?q=${encodeURIComponent(q)}`);
      } catch {
        return { users: [] };
      }
    }
  }

  public static async searchPosts(q: string, limit: number = 20, offset: number = 0): Promise<{ posts: Post[]; count: number }> {
    try {
      return await this.request(`/v1/search/posts?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`);
    } catch {
      return { posts: [], count: 0 };
    }
  }

  /** Recherche globale unifiée : posts + utilisateurs + livres + DMs (limit/section). */
  public static async searchUnified(q: string, limit: number = 5): Promise<UnifiedSearchResult> {
    try {
      return await this.cachedRequest<UnifiedSearchResult>(`/v1/search/unified?q=${encodeURIComponent(q)}&limit=${limit}`, 15000);
    } catch {
      return { posts: [], users: [], books: [], messages: [], total: 0 };
    }
  }

  /** Vote (modifiable) à un sondage de post. */
  public static async votePoll(postId: string, optionId: string): Promise<{ success: boolean; poll: Poll }> {
    this.invalidateCache('/v1/posts/');
    return this.request(`/v1/posts/${postId}/poll/vote`, {
      method: 'POST',
      body: JSON.stringify({ option_id: optionId }),
    });
  }

  /** Statistiques créateur d'un post (auteur uniquement). */
  public static async getPostStats(postId: string, period: StatsPeriod = '7d'): Promise<PostStats> {
    return this.cachedRequest(`/v1/posts/${postId}/stats?period=${period}`, 30000);
  }

  /** Statistiques créateur agrégées (?period=7d|30d|90d|12m, défaut 30d). */
  public static async getCreatorStats(period: StatsPeriod = '30d'): Promise<CreatorStats> {
    return this.cachedRequest(`/v1/users/me/creator-stats?period=${period}`, 60000);
  }

  /** Visites profil agrégées (?period=7d|30d|90d|12m, défaut 30d, soi-même uniquement). */
  public static async getProfileViews(period: StatsPeriod = '30d'): Promise<{ period: string; total: number; series: Array<{ day: string; views: number }> }> {
    return this.cachedRequest(`/v1/users/me/profile-views?period=${period}`, 60000);
  }

  /** Track une visite profil (fire-and-forget, anti-spam serveur 1/24h, pas d'auto-comptage). */
  public static async trackProfileView(username: string, source = 'profile'): Promise<{ success: boolean; counted?: boolean }> {
    const clean = username.replace(/^@/, '');
    if (!clean) return { success: false };
    const body = JSON.stringify({ source });
    try {
      return await this.request(`/v1/profiles/${encodeURIComponent(clean)}/view`, { method: 'POST', body });
    } catch {
      return { success: false };
    }
  }

  /** Traduction d'un texte brut (ex : message DM) via /v1/ai/translate. */
  public static async translateText(text: string, targetLang: string): Promise<TranslateResult> {
    return this.request('/v1/ai/translate', {
      method: 'POST',
      body: JSON.stringify({ text, target_lang: targetLang }),
    });
  }

  /** Suggestions de comptes pour l'onboarding (10 populaires non suivis). */
  public static async getOnboardingSuggestions(): Promise<{ users: Array<{ id: number; username: string; display_name?: string; avatar_url?: string; is_verified?: boolean; followers_count?: number; bio?: string }> }> {
    try {
      return await this.cachedRequest('/v1/onboarding/suggestions', 60000);
    } catch {
      return { users: [] };
    }
  }

  /** Marque l'onboarding comme terminé. */
  public static async completeOnboarding(): Promise<{ success: boolean }> {
    return this.request('/v1/onboarding/complete', { method: 'POST' });
  }

  /** Épingle un message dans une conversation (max 3, adressage partnerId). */
  public static async pinMessage(partnerId: string | number, messageId: string): Promise<{ success: boolean; pinned: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/conversations/${partnerId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ message_id: messageId }),
    });
  }

  /** Désépingle un message d'une conversation. */
  public static async unpinMessage(partnerId: string | number, messageId: string): Promise<{ success: boolean; pinned: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/conversations/${partnerId}/pin/${messageId}`, { method: 'DELETE' });
  }

  /** Recherche plein texte dans une conversation DM. */
  public static async searchDMMessages(partnerId: string | number, q: string): Promise<{ messages: DirectMessage[] }> {
    try {
      return await this.request(`/v1/dms/messages/${partnerId}/search?q=${encodeURIComponent(q)}`);
    } catch {
      return { messages: [] };
    }
  }

  /** Marque manuellement une conversation comme non lue. */
  public static async markConversationUnread(partnerId: string | number): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/dms/conversations/${partnerId}/mark-unread`, { method: 'POST' });
  }

  /** Posts programmés de l'utilisateur courant (tri scheduled_at ASC). */
  public static async getScheduledPosts(): Promise<{ posts: Post[] }> {
    try {
      return await this.cachedRequest<{ posts: Post[] }>('/v1/posts/scheduled', 15000);
    } catch {
      return { posts: [] };
    }
  }

  /** Replanifie un post (scheduled_at=null → publie aussitôt). */
  public static async reschedulePost(postId: string, scheduledAt: string | null): Promise<{ success: boolean; status?: string; scheduled_at?: string }> {
    this.invalidateCache('/v1/posts/');
    return this.request(`/v1/posts/${postId}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify({ scheduled_at: scheduledAt }),
    });
  }

  /** Brouillons serveur (multi-appareils). */
  public static async getDrafts(): Promise<{ drafts: ServerDraft[] }> {
    try {
      return await this.cachedRequest<{ drafts: ServerDraft[] }>('/v1/drafts', 15000);
    } catch {
      return { drafts: [] };
    }
  }

  public static async saveDraft(draft: { id?: string; html: string; text: string; visibility?: string; scheduled_at?: string | null; ai_generated?: boolean; media_assets?: Array<{ url: string; media_type?: string; size?: number; alt_text?: string }> }): Promise<{ success: boolean; id: string }> {
    if (draft.id) {
      return this.request(`/v1/drafts/${draft.id}`, {
        method: 'PUT',
        body: JSON.stringify(draft),
      });
    }
    return this.request('/v1/drafts', {
      method: 'POST',
      body: JSON.stringify(draft),
    });
  }

  public static async deleteDraft(id: string): Promise<{ success: boolean }> {
    return this.request(`/v1/drafts/${id}`, { method: 'DELETE' });
  }

  /** Répond à une invitation de co-signature. */
  public static async respondToCollab(postId: string, accept: boolean): Promise<{ success: boolean; status: string }> {
    this.invalidateCache('/v1/posts/');
    const action = accept ? 'accept' : 'decline';
    return this.request(`/v1/posts/${postId}/collaborate/${action}`, { method: 'POST' });
  }

  public static async getUserLikedPosts(username: string): Promise<{ posts: Post[] }> {
    const cleanUser = username.trim().replace(/^@/, '');
    try {
      return await this.cachedRequest<{ posts: Post[] }>(`/v1/profiles/${encodeURIComponent(cleanUser)}/likes`, 15000);
    } catch {
      return { posts: [] };
    }
  }

  public static async createPost(
    content: string,
    media_url?: string,
    media_assets?: Array<{ url: string; media_type: string; size?: number; alt_text?: string }>,
    options?: { aiGenerated?: boolean; quotedPostId?: string; scheduledAt?: string | null; visibility?: 'public' | 'followers' | 'circle' | 'private'; poll?: { question?: string; options: string[]; duration_hours: number }; collaboratorUsername?: string; mediaPositions?: number[] }
  ): Promise<{ success: boolean; post: Post }> {
    const payload = {
      content,
      media_url,
      media_assets,
      ai_generated: options?.aiGenerated,
      quoted_post_id: options?.quotedPostId,
      scheduled_at: options?.scheduledAt || undefined,
      visibility: options?.visibility || 'public',
      poll: options?.poll,
      collaborator_username: options?.collaboratorUsername,
      media_positions: options?.mediaPositions,
    };
    return this.request('/v1/posts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Met à jour une Vibe existante (auteur uniquement). */
  public static async updatePost(
    id: string,
    content: string,
    media_assets?: Array<{ url: string; media_type: string; size?: number; alt_text?: string }>,
    options?: { scheduledAt?: string | null; visibility?: 'public' | 'followers' | 'circle' | 'private'; mediaPositions?: number[] }
  ): Promise<{ success: boolean; post: Post }> {
    const payload = {
      content,
      media_assets,
      scheduled_at: options?.scheduledAt,
      visibility: options?.visibility,
      media_positions: options?.mediaPositions,
    };
    return this.request(`/v1/posts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  public static async getPost(id: string): Promise<{ post: Post }> {
    return this.request(`/v1/posts/${id}`);
  }

  public static async deletePost(id: string): Promise<{ success: boolean }> {
    return this.request(`/v1/posts/${id}`, { method: 'DELETE' });
  }

  public static async toggleLike(id: string): Promise<{ success: boolean; liked: boolean }> {
    return this.request(`/v1/posts/${id}/like`, { method: 'POST' });
  }

  public static async toggleRepost(id: string): Promise<{ success: boolean; reposted: boolean }> {
    return this.request(`/v1/posts/${id}/repost`, { method: 'POST' });
  }

  public static async toggleBookmark(id: string): Promise<{ success: boolean; bookmarked: boolean }> {
    return this.request(`/v1/posts/${id}/bookmark`, { method: 'POST' });
  }

  // ─────────────────────────────────────────────
  // LIVRES — collections de « Vibe préférées » (max 5 possédés par compte, collaboratifs)
  // ─────────────────────────────────────────────
  public static async getBooks(postId?: string): Promise<{ success: boolean; books: VibeBook[]; maxBooks: number; ownedCount: number }> {
    const qs = postId ? `?post_id=${encodeURIComponent(postId)}` : '';
    return this.request(`/v1/books${qs}`);
  }

  public static async createBook(title: string, icon: string, isPublic = false): Promise<{ success: boolean; book: VibeBook }> {
    // La conversation Messages du Livre est créée côté serveur : rafraîchir la liste DM
    this.invalidateCache('/dms/');
    const body = JSON.stringify({ title, icon, is_public: isPublic });
    return this.request('/v1/books', { method: 'POST', body });
  }

  /** Recherche les Livres publics par titre (mention @livre / attachement dans un post). */
  public static async searchPublicBooks(q: string): Promise<{ success: boolean; books: Array<{ id: string; title: string; icon?: string; owner_username?: string; owner_display_name?: string; members_count?: number; items_count?: number }> }> {
    const qs = `?q=${encodeURIComponent(q)}`;
    return this.request(`/v1/books/public${qs}`);
  }

  public static async updateBook(bookId: string, data: { title?: string; icon?: string; is_public?: boolean }): Promise<{ success: boolean; book: VibeBook }> {
    const body = JSON.stringify(data);
    return this.request(`/v1/books/${bookId}/update`, { method: 'POST', body });
  }

  public static async deleteBook(bookId: string): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/books/${bookId}`, { method: 'DELETE' });
  }

  /** Enregistre / retire une Vibe d'un Livre (toggle). */
  public static async toggleBookItem(bookId: string, postId: string): Promise<{ success: boolean; saved: boolean }> {
    return this.request(`/v1/books/${bookId}/posts/${postId}`, { method: 'POST' });
  }

  /** Contenu d'un Livre : Vibe partagées + membres. */
  public static async getBookPosts(bookId: string): Promise<{ success: boolean; book: VibeBook; members: VibeBookMember[]; posts: VibeBookPost[] }> {
    return this.request(`/v1/books/${bookId}/posts`);
  }

  /** Rejoint un Livre par code (ou URL de partage) — adhésion immédiate. */
  public static async joinBook(code: string): Promise<{ success: boolean; book: VibeBook; already_member?: boolean }> {
    this.invalidateCache('/dms/');
    const body = JSON.stringify({ code });
    return this.request('/v1/books/join', { method: 'POST', body });
  }

  /** Membres d'un Livre (qui a rejoint). */
  public static async getBookMembers(bookId: string): Promise<{ success: boolean; members: VibeBookMember[] }> {
    return this.request(`/v1/books/${bookId}/members`);
  }

  /** Quitte un Livre collaboratif (membres non créateurs). */
  public static async leaveBook(bookId: string): Promise<{ success: boolean }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/books/${bookId}/leave`, { method: 'POST' });
  }

  /** Régénère le code de partage d'un Livre (créateur uniquement). */
  public static async regenerateBookCode(bookId: string): Promise<{ success: boolean; join_code: string }> {
    return this.request(`/v1/books/${bookId}/regenerate-code`, { method: 'POST' });
  }

  /** Livres (du compte courant) contenant un post donné — badge PostCard. */
  public static async getBooksForPost(postId: string): Promise<{ success: boolean; book_ids: string[] }> {
    return this.request(`/v1/books/for-post/${postId}`);
  }

  /** Épingle / désépingle une Vibe dans un Livre (max 3, membres autorisés). */
  public static async pinBookPost(bookId: string, postId: string, pinned: boolean): Promise<{ success: boolean; pinned: boolean }> {
    return this.request(`/v1/books/${bookId}/posts/${postId}/pin`, {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    });
  }

  /** Exclut un membre d'un Livre (créateur uniquement). */
  public static async kickBookMember(bookId: string, userId: string | number): Promise<{ success: boolean; removed: number }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/books/${bookId}/members/${userId}`, { method: 'DELETE' });
  }

  /** Transfère la propriété d'un Livre à un membre (créateur uniquement). */
  public static async transferBookOwnership(bookId: string, userId: string | number): Promise<{ success: boolean; new_owner: number }> {
    this.invalidateCache('/dms/');
    return this.request(`/v1/books/${bookId}/members/${userId}/transfer-ownership`, { method: 'POST' });
  }

  /** Discussion du Livre : liste des commentaires (pagée). */
  public static async getBookComments(bookId: string, limit = 50, offset = 0): Promise<{ success: boolean; comments: BookComment[] }> {
    return this.request(`/v1/books/${bookId}/comments?limit=${limit}&offset=${offset}`);
  }

  /** Ajoute un commentaire à la discussion du Livre (réponse citée optionnelle). */
  public static async addBookComment(bookId: string, content: string, replyToId?: string | null): Promise<{ success: boolean; comment: BookComment }> {
    return this.request(`/v1/books/${bookId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content, ...(replyToId ? { reply_to_id: replyToId } : {}) }),
    });
  }

  /** Supprime un commentaire de la discussion (auteur ou créateur du Livre). */
  public static async deleteBookComment(bookId: string, commentId: string): Promise<{ success: boolean }> {
    return this.request(`/v1/books/${bookId}/comments/${commentId}`, { method: 'DELETE' });
  }

  /** Réagit à un message de la discussion du Livre (toggle emoji). */
  public static async reactBookComment(
    bookId: string,
    commentId: string,
    emoji: string
  ): Promise<{ success: boolean; reacted: boolean; reactions: { emoji: string; count: number; mine: boolean }[] }> {
    return this.request(`/v1/books/${bookId}/comments/${commentId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  }

  /** Abonnés d'un profil (liste paginée, avec état « je suis »). */
  public static async getProfileFollowers(username: string, limit = 20, offset = 0): Promise<{ users: ProfileListUser[]; has_more: boolean }> {
    return this.request(`/v1/profiles/${username}/followers?limit=${limit}&offset=${offset}`);
  }

  /** Abonnements d'un profil (liste paginée, avec état « je suis »). */
  public static async getProfileFollowing(username: string, limit = 20, offset = 0): Promise<{ users: ProfileListUser[]; has_more: boolean }> {
    return this.request(`/v1/profiles/${username}/following?limit=${limit}&offset=${offset}`);
  }

  /** Retour d'algorithme sur un post : 'more' | 'less' | null (désactive). */
  public static async sendPostFeedback(id: string, value: 'more' | 'less' | null): Promise<{ success: boolean; my_feedback: 'more' | 'less' | null }> {
    return this.request(`/v1/posts/${id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ value }),
    });
  }

  /**
   * Incrémente le compteur d'impressions d'un post. Appelé fire-and-forget
   * par le tracking de vues (IntersectionObserver). Le compteur est
   * volontairement approximatif côté affichage.
   * Accepte le temps passé pour le profil temporel (post_views).
   */
  public static async viewPost(id: string, opts?: { duration_ms?: number; dwell_ms?: number; visible_ratio?: number; source?: string }): Promise<{ success: boolean; views_count: number | null }> {
    const body = opts ? JSON.stringify({ duration_ms: opts.duration_ms, dwell_ms: opts.dwell_ms, visible_ratio: opts.visible_ratio, source: opts.source }) : undefined;
    return this.request(`/v1/posts/${id}/view`, { method: 'POST', ...(body ? { body } : {}) });
  }

  /** Épingler / désépingler un post sur son profil (max 2, contrôlé serveur). */
  public static async setPostPinned(id: string, pinned: boolean): Promise<{ success: boolean; pinned: boolean; pinned_count?: number; code?: string; error?: string }> {
    // La politique d'alias est dans request() : PIN_LIMIT et les autres erreurs
    // métier remontent directement, sans une seconde mutation.
    return this.request(`/v1/posts/${id}/pin`, {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    });
  }

  /** Épingler / retirer de son profil un post d'un autre compte (max 2 au total, contrôlé serveur). */
  public static async setPostProfilePinned(id: string, pinned: boolean): Promise<{ success: boolean; pinned: boolean; pinned_count?: number; code?: string; error?: string }> {
    return this.request(`/v1/posts/${id}/profile-pin`, {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    });
  }

  // ─────────────────────────────────────────────
  // COMMENTS
  // ─────────────────────────────────────────────
  public static async getComments(postId: string): Promise<{ comments: Comment[]; aiDigest: string | null; count: number }> {
    return this.cachedRequest(`/v1/posts/${postId}/comments`, 10000);
  }

  public static async addComment(
    postId: string,
    content: string,
    parent_comment_id?: string,
    media_assets?: Array<{ url: string; media_type: string; alt_text?: string }>
  ): Promise<{ success: boolean; comment: Comment; ai_pending?: boolean }> {
    const payload = { content, parent_comment_id, media_assets };
    return this.request(`/v1/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public static async likeComment(postId: string, commentId: string): Promise<{ success: boolean; liked: boolean; likes_count: number }> {
    return this.request(`/v1/posts/${postId}/comments/${commentId}/like`, { method: 'POST' });
  }

}
