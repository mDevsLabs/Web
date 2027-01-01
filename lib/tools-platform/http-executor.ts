import "server-only";

import { getRedisClient } from "@/lib/cache/redis-client";
import { redactMcpText } from "@/lib/mcp/redaction";
import { safeFetchText } from "@/lib/web/safe-fetch";
import { validateAndResolveUrl } from "@/lib/web/ssrf";
import {
  type AppManifest,
  type AppToolDeclaration,
  COMMUNITY_APP_LIMITS,
} from "./manifest";

/**
 * Moteur déclaratif HTTP REST pour les Applications de la communauté (Q20 & Q28).
 *
 * Aucune exécution de code utilisateur côté serveur : le créateur déclare des
 * actions HTTP typées dans son manifeste, et ce moteur les exécute sous :
 *  - allowlist stricte des hôtes déclarés (`manifest.network.hosts`, HTTPS),
 *  - protection SSRF DNS-pinned (`validateAndResolveUrl` + `safeFetchText`),
 *  - plafonds durs non contournables : 30 s, 1 Mo req, 2 Mo res, 60 req/min,
 *  - injection serveur-only des secrets d'installation et redaction des sorties.
 */

type RateBucket = { count: number; resetAt: number };
const MAX_RATE_LIMIT_BUCKETS = 10_000;
const rateLimitBuckets = new Map<string, RateBucket>();

function pruneRateLimitBuckets(now: number): void {
  for (const [k, v] of rateLimitBuckets) {
    if (v.resetAt <= now) {
      rateLimitBuckets.delete(k);
    }
  }
  while (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
    const oldest = rateLimitBuckets.keys().next().value;
    if (oldest === undefined) break;
    rateLimitBuckets.delete(oldest);
  }
}

async function consumeRateLimit(
  key: string,
  maxPerMin: number
): Promise<boolean> {
  const limit = Math.min(
    Math.max(1, maxPerMin),
    COMMUNITY_APP_LIMITS.maxRateLimitPerMin
  );
  const redis = await getRedisClient().catch(() => null);
  if (redis) {
    const redisKey = `mai:app:rl:${key}`;
    try {
      const count = await redis.incr(redisKey);
      if (count === 1) {
        await redis.expire(redisKey, 60);
      }
      return count <= limit;
    } catch {
      // Repli mémoire ci-dessous si Redis échoue momentanément.
    }
  }
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    // BUG-76 : purger les buckets expirés et borner la taille de la Map.
    if (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      pruneRateLimitBuckets(now);
    }
    rateLimitBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function interpolatePathTemplate(
  pathTemplate: string,
  args: Record<string, unknown>
): string {
  const rendered = pathTemplate.replaceAll(
    /\{([a-zA-Z0-9_]+)\}/g,
    (_, key: string) => {
      const value = args[key];
      if (value === undefined || value === null) {
        throw new Error(`Paramètre de chemin manquant : ${key}.`);
      }
      return encodeURIComponent(String(value));
    }
  );
  if (!rendered.startsWith("/") || rendered.includes("..")) {
    throw new Error("Chemin HTTP résolu invalide.");
  }
  return rendered;
}

function interpolateObjectTemplate(
  template: unknown,
  args: Record<string, unknown>
): unknown {
  if (typeof template === "string") {
    const exactMatch = template.match(/^\{\{([a-zA-Z0-9_]+)\}\}$/);
    if (exactMatch) {
      return args[exactMatch[1]];
    }
    return template.replaceAll(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key: string) =>
      args[key] === undefined || args[key] === null ? "" : String(args[key])
    );
  }
  if (Array.isArray(template)) {
    return template.map((item) => interpolateObjectTemplate(item, args));
  }
  if (template && typeof template === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
      out[k] = interpolateObjectTemplate(v, args);
    }
    return out;
  }
  return template;
}

export type DeclarativeHttpExecutionResult =
  | {
      data: unknown;
      durationMs: number;
      ok: true;
      status: number;
      url: string;
    }
  | {
      durationMs: number;
      error: string;
      ok: false;
      status?: number;
    };

export async function executeDeclarativeHttpAction(params: {
  appKey: string;
  args: Record<string, unknown>;
  manifest: AppManifest;
  secretToken?: string | null;
  tool: AppToolDeclaration;
  userId: string;
}): Promise<DeclarativeHttpExecutionResult> {
  const startedAt = Date.now();

  if (!params.tool.http) {
    return {
      durationMs: 0,
      error: "Cet outil ne déclare aucune action HTTP exécutable.",
      ok: false,
    };
  }

  const baseUrlRaw = params.manifest.auth.apiBaseUrl;
  if (!baseUrlRaw) {
    return {
      durationMs: 0,
      error: "L'URL de base API (apiBaseUrl) n'est pas configurée.",
      ok: false,
    };
  }

  const rateKey = `${params.userId}:${params.appKey}`;
  if (
    !(await consumeRateLimit(rateKey, params.manifest.network.rateLimitPerMin))
  ) {
    return {
      durationMs: Date.now() - startedAt,
      error:
        "Limite de débit atteinte pour cette application (max 60 req/min).",
      ok: false,
      status: 429,
    };
  }

  let targetUrl: URL;
  try {
    const base = new URL(baseUrlRaw);
    if (base.protocol !== "https:" || base.username || base.password) {
      throw new Error("Seul HTTPS sans identifiants intégrés est autorisé.");
    }
    const allowedHosts = new Set(
      [base.host.toLowerCase(), ...params.manifest.network.hosts].map((h) =>
        h.toLowerCase()
      )
    );
    const renderedPath = interpolatePathTemplate(
      params.tool.http.pathTemplate,
      params.args
    );
    targetUrl = new URL(renderedPath, base);
    if (
      targetUrl.protocol !== "https:" ||
      !allowedHosts.has(targetUrl.host.toLowerCase())
    ) {
      throw new Error(
        `Hôte refusé (${targetUrl.host}) : non déclaré dans le manifeste.`
      );
    }

    // Paramètres de requête déclarés
    if (params.tool.http.queryMapping) {
      for (const [queryName, argKey] of Object.entries(
        params.tool.http.queryMapping
      )) {
        const val = params.args[argKey];
        if (val !== undefined && val !== null && String(val).length > 0) {
          targetUrl.searchParams.set(queryName, String(val));
        }
      }
    }
  } catch (error) {
    return {
      durationMs: Date.now() - startedAt,
      error:
        error instanceof Error
          ? redactMcpText(error.message)
          : "Construction de l'URL refusée.",
      ok: false,
    };
  }

  // Validation DNS + anti-SSRF
  const ssrf = await validateAndResolveUrl(targetUrl.toString());
  if (ssrf.error || !ssrf.host) {
    return {
      durationMs: Date.now() - startedAt,
      error: ssrf.error ?? "Adresse distante refusée par la politique SSRF.",
      ok: false,
    };
  }

  const headers: Record<string, string> = {
    Accept: "application/json, text/plain;q=0.9",
    "User-Agent": "mAI-Tools/1.0",
    ...(params.tool.http.headers ?? {}),
  };

  // Injection serveur-only du secret d'installation
  const token = params.secretToken?.trim();
  if (token) {
    const authKind = params.manifest.auth.kind;
    if (authKind === "custom_headers" && params.manifest.auth.headerName) {
      headers[params.manifest.auth.headerName] = token;
    } else if (
      authKind === "personal_token" &&
      params.manifest.auth.queryParamName
    ) {
      targetUrl.searchParams.set(params.manifest.auth.queryParamName, token);
    } else {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let bodyStr: string | undefined;
  if (
    params.tool.http.method !== "GET" &&
    params.tool.http.bodyTemplate !== undefined
  ) {
    const renderedBody = interpolateObjectTemplate(
      params.tool.http.bodyTemplate,
      params.args
    );
    bodyStr = JSON.stringify(renderedBody);
    const reqBytes = Buffer.byteLength(bodyStr, "utf8");
    if (reqBytes > COMMUNITY_APP_LIMITS.maxRequestBytes) {
      return {
        durationMs: Date.now() - startedAt,
        error: `Corps de requête trop volumineux (${reqBytes} octets, max 1 Mo).`,
        ok: false,
        status: 413,
      };
    }
    headers["Content-Type"] = "application/json";
  }

  const timeoutMs = Math.min(
    params.manifest.network.maxTimeoutMs,
    COMMUNITY_APP_LIMITS.maxTimeoutMs
  );

  const response = await safeFetchText(targetUrl.toString(), {
    body: bodyStr,
    headers,
    maxBytes: COMMUNITY_APP_LIMITS.maxResponseBytes,
    method: params.tool.http.method,
    timeoutMs,
  });

  const durationMs = Date.now() - startedAt;

  if (!response.ok) {
    return {
      durationMs,
      error: redactMcpText(
        response.error || `Erreur HTTP ${response.status ?? "inconnue"}.`
      ),
      ok: false,
      status: response.status,
    };
  }

  const sanitizedText = redactMcpText(response.text);
  let parsedData: unknown = sanitizedText;
  try {
    parsedData = JSON.parse(sanitizedText);
  } catch {
    // Réponse texte brut conservée telle quelle après redaction.
  }

  return {
    data: parsedData,
    durationMs,
    ok: true,
    status: response.status ?? 200,
    url: `${targetUrl.origin}${targetUrl.pathname}`,
  };
}
