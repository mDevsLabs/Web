import type { Hono } from "npm:hono@4";
import {
  releaseApiRequestQuota,
  reserveApiQuotaOrRefuse,
  shouldReleaseQuota,
} from "./api-quota.ts";
import {
  AccountBlockedError,
  AccountNotFoundError,
  AuthAuthorityUnavailableError,
} from "./auth-revocation.ts";
import {
  getDb,
  getTierRequestLimit,
  getUserQuotaBoost,
  getWeekData,
  normalizeTier,
  rateLimitShared,
  verifyToken,
} from "./config.ts";
import type { SqlClient } from "./openrouter-models.ts";

/**
 * Routes publiques de l'API, séparées par MÉTHODE.
 *
 * Le préfixe seul ne disait pas ce qu'on exposait : `/v1/posts*` englobait la
 * création, la modification et la suppression de publications, et `/search*`
 * acceptait `/searchXYZ` (préfixe sans délimiteur). Une route est désormais
 * publique soit parce qu'elle est un point d'authentification (liste exacte,
 * toutes méthodes), soit parce qu'elle est une LECTURE (GET/HEAD) d'une
 * ressource publique, avec un segment exact ou terminé par `/`.
 */
const ROUTES_AUTH_PUBLIQUES = new Set([
  "/",
  "/api",
  "/api/",
  "/v1",
  "/v1/",
  "/vibe",
  "/vibe/",
  "/api/vibe",
  "/api/vibe/",
  "/v1/login",
  "/v1/register",
  "/v1/verify-login",
  "/v1/verify-register",
  "/v1/resend-code",
]);

const CHEMINS_LECTURE_PUBLICS = new Set([
  "/feed",
  "/search",
  "/v1/models",
  "/models",
  "/v1beta/models",
  "/v1/models/images",
  "/models/images",
  "/v1/images/models",
  "/images/models",
  "/v1/models/speech",
  "/models/speech",
  "/v1/speech/models",
  "/speech/models",
  "/v1/speech/voices",
  "/speech/voices",
  "/v1/audio/models",
  "/v1/audio/voices",
  "/v1/models/mai",
  "/v1/mai/models",
  "/models/mai",
  "/mai/models",
  "/v1/status",
  "/status",
  "/v1/web/search",
]);

const PREFIXES_LECTURE_PUBLICS = [
  "/v1/models/images/",
  "/models/images/",
  "/v1/web/",
  "/v1/feed",
  "/api/vibe/feed",
  "/vibe/feed",
  "/v1/posts",
  "/api/vibe/posts",
  "/v1/trends",
  "/api/vibe/trends",
  "/v1/profiles",
  "/api/vibe/profiles",
  "/v1/search",
  "/api/vibe/search",
  "/vibe/search",
  "/search",
] as const;

/** Un préfixe ne correspond qu'à un segment complet (`/v1/posts` ≠ `/v1/postsXYZ`). */
function correspondAuPrefixe(pathname: string, prefixe: string): boolean {
  if (prefixe.endsWith("/")) {
    return pathname.startsWith(prefixe);
  }
  return pathname === prefixe || pathname.startsWith(`${prefixe}/`);
}

/**
 * Décide si une requête peut être servie sans authentification.
 *
 * Seules les LECTURES (`GET`/`HEAD`) des ressources publiques le peuvent. Une
 * mutation (`POST`, `PATCH`, `DELETE`) exige une identité, même sur un chemin
 * dont la lecture est publique.
 */
export function isPublicApiRoute(pathname: string, method: string): boolean {
  if (ROUTES_AUTH_PUBLIQUES.has(pathname)) {
    return true;
  }
  if (method !== "GET" && method !== "HEAD") {
    return false;
  }
  return (
    CHEMINS_LECTURE_PUBLICS.has(pathname) ||
    PREFIXES_LECTURE_PUBLICS.some((prefixe) =>
      correspondAuPrefixe(pathname, prefixe)
    )
  );
}

export function registerMiddleware(
  app: Hono,
  database: () => SqlClient = getDb
) {
  // Middleware global pour Auth, Rate limiting & Logging sur toutes les routes d'API
  app.use("*", async (c, next) => {
    // Preflight CORS : laisser passer sans auth (géré par le middleware CORS de main.ts)
    if (c.req.method === "OPTIONS") {
      await next();
      return;
    }

    const path = c.req.path;

    // Détection des routes d'API
    const isApiRoute =
      path.startsWith("/v1/") ||
      path.startsWith("/v1beta/") ||
      path === "/v1/models" ||
      path === "/models" ||
      path.startsWith("/models/") ||
      path === "/v1beta/models" ||
      path === "/chat/completions" ||
      path.startsWith("/chat/") ||
      path === "/messages" ||
      path.startsWith("/messages/") ||
      path === "/speech" ||
      path.startsWith("/speech/") ||
      path === "/images" ||
      path.startsWith("/images/") ||
      path === "/images/generations" ||
      path === "/mj" ||
      path.startsWith("/mj/") ||
      path.startsWith("/v1/mj/") ||
      path === "/audio/speech" ||
      path.startsWith("/audio/") ||
      path === "/usage/speech" ||
      path === "/v1/usage/speech" ||
      path === "/usage" ||
      path === "/v1/usage" ||
      path === "/log-usage" ||
      path === "/v1/log-usage" ||
      path === "/v1/status" ||
      path === "/status";

    if (!isApiRoute) {
      await next();
      return;
    }

    // Le flux SSE s'authentifie lui-même : en-tête `Authorization`, ou jeton
    // SSE éphémère à usage unique dans `?token=` émis par
    // `POST /v1/realtime/token`. Le middleware ne peut pas le vérifier sans le
    // consommer, donc il laisse passer — et le handler refuse tout ce qui n'est
    // pas un jeton SSE valide (un JWT de session en query est rejeté).
    if (
      path === "/v1/realtime/stream" ||
      path === "/realtime/stream" ||
      path === "/vibe/realtime/stream" ||
      path === "/api/vibe/realtime/stream"
    ) {
      await next();
      return;
    }

    const isPublicRoute = isPublicApiRoute(path, c.req.method);

    const authHeader =
      c.req.header("Authorization") || c.req.header("authorization");
    const headerApiKey =
      c.req.header("x-api-key") ||
      c.req.header("X-API-Key") ||
      c.req.header("x-goog-api-key") ||
      c.req.header("X-Goog-Api-Key");
    // AUCUN identifiant n'est lu dans la query string.
    //
    // `?api_key=`, `?key=` et `?token=` acceptaient des credentials dans l'URL :
    // ils finissaient dans les journaux d'accès (Val Town, CDN, proxys),
    // l'historique navigateur et l'en-tête `Referer`. L'authentification passe
    // exclusivement par `Authorization`, `x-api-key` ou `x-goog-api-key`. Le
    // flux SSE utilise un jeton éphémère dédié (voir realtime.ts).
    let rawApiKey =
      (authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : authHeader) ||
      headerApiKey ||
      null;

    if (rawApiKey) {
      rawApiKey = rawApiKey.trim();
      if (
        rawApiKey === "" ||
        rawApiKey === "null" ||
        rawApiKey === "undefined" ||
        rawApiKey === "Bearer"
      ) {
        rawApiKey = null;
      }
    }

    const apiKey = rawApiKey;
    const startTime = Date.now();

    // `Deno` n'existe pas dans le runtime Next : une référence directe faisait
    // échouer chaque requête en `ReferenceError`.
    const systemMaiApiKey =
      (globalThis as any).Deno?.env?.get?.("MAI_API_KEY") ??
      (typeof process === "undefined" ? undefined : process.env?.MAI_API_KEY);

    let userPlan = "Free";
    let currentUserId: string | null = null;
    const currentApiKey: string | null = apiKey;
    let matchedApiKey: string | null = null;
    // Authentification par clé API enregistrée (par opposition à un JWT de session ou à la clé système)
    let isRegisteredApiKey = false;
    // Authentification par JWT de session : elle ne consomme pas le quota des
    // clés API, mais un quota par compte lui est appliqué plus bas — sans quoi
    // le JWT contournait entièrement le plafond des clés.
    let isSessionJwt = false;

    // Comparaison à temps constant sans révéler la LONGUEUR du secret.
    //
    // L'ancienne version retournait immédiatement quand les tailles
    // différaient : un attaquant apprenait, caractère par caractère, la
    // longueur de `MAI_API_KEY`. On compare désormais les empreintes SHA-256
    // (toujours 32 octets) : la durée ne dépend ni du contenu ni de la taille.
    async function comparerSecret(a: string, b: string): Promise<boolean> {
      const encodeur = new TextEncoder();
      const [empreinteA, empreinteB] = await Promise.all([
        crypto.subtle.digest("SHA-256", encodeur.encode(a)),
        crypto.subtle.digest("SHA-256", encodeur.encode(b)),
      ]);
      const octetsA = new Uint8Array(empreinteA);
      const octetsB = new Uint8Array(empreinteB);
      let diff = 0;
      for (let i = 0; i < octetsA.length; i++) {
        diff |= octetsA[i] ^ octetsB[i];
      }
      return diff === 0;
    }

    // Résolution de l'authentification : Clé API utilisateur enregistrée, Clé système, ou Token JWT.
    //
    // Aucun privilège n'est tiré du PRÉFIXE de la clé (`mai-max-…`) : une clé
    // inconnue ne doit pas ouvrir un catalogue payant. Après authentification,
    // seule la colonne `users.tier` (forfait actuel du compte) fait autorité ;
    // une clé créée sous un forfait supérieur suit donc une rétrogradation.
    if (apiKey) {
      try {
        // `database()` doit rester DANS le try : une base injoignable au moment de
        // l'ouverture est exactement le cas que ce bloc doit attraper, sinon
        // l'exception remonte hors du middleware et la requête n'est ni servie
        // ni refusée proprement.
        const sql = database();
        const rows = await sql`
          SELECT k.*, u.tier as user_tier, u.id as u_id, u.is_blocked as user_blocked
          FROM mprojects_api_keys k
          LEFT JOIN users u ON k.user_id = u.id::text
          WHERE k.api_key = ${apiKey}::text
          LIMIT 1
        `;

        if (rows.length > 0) {
          const apiKeyData = rows[0];
          // Une clé orpheline (propriétaire supprimé) n'authentifie personne :
          // elle ne peut ni recevoir un forfait de repli ni consommer un quota.
          const ownerExists = Boolean(apiKeyData.u_id);
          const keyActive = apiKeyData.is_active !== false;

          if (apiKeyData.user_blocked === true) {
            return c.json(
              {
                blocked: true,
                error:
                  "Ce compte est bloqué. Contactez le support pour demander sa réactivation.",
              },
              403
            );
          }

          if (!keyActive || !ownerExists) {
            // Route publique : la clé n'accorde RIEN, la requête reste au
            // niveau public le plus strict. Route privée : refus explicite.
            if (!isPublicRoute) {
              return c.json({ error: "Invalid API Key." }, 403);
            }
          } else {
            userPlan = normalizeTier(apiKeyData.user_tier);
            currentUserId = String(apiKeyData.u_id);
            matchedApiKey = apiKeyData.api_key || apiKey;
            isRegisteredApiKey = true;
          }
        } else if (
          systemMaiApiKey &&
          (await comparerSecret(apiKey, systemMaiApiKey))
        ) {
          userPlan = "Plus";
          currentUserId = "system-mai";
        } else {
          // Tenter de valider le token comme un JWT de session.
          //
          // Le try interne ne couvre QUE la vérification du jeton : un état
          // d'autorité indisponible est une panne (503), un jeton révoqué ou
          // un compte bloqué est un refus (403).
          let sessionPayload: { sub?: string; tier?: string } | null = null;
          try {
            sessionPayload = (await verifyToken(apiKey)) as {
              sub?: string;
              tier?: string;
            };
          } catch (tokenError) {
            if (tokenError instanceof AuthAuthorityUnavailableError) {
              console.error(
                "[auth] Autorité de session indisponible:",
                tokenError.message
              );
              return c.json(
                { error: "Authentication service unavailable." },
                503
              );
            }
            if (tokenError instanceof AccountBlockedError) {
              return c.json(
                {
                  blocked: true,
                  error:
                    "Ce compte est bloqué. Contactez le support pour demander sa réactivation.",
                },
                403
              );
            }
            if (tokenError instanceof AccountNotFoundError) {
              // Compte supprimé : le jeton n'a plus de porteur. 401 explicite,
              // pas un 403 « clé invalide » qui laisserait croire à une erreur
              // de configuration côté client.
              return c.json(
                { error: "Session invalidée : compte introuvable." },
                401
              );
            }
            if (!isPublicRoute) {
              return c.json({ error: "Invalid API Key." }, 403);
            }
          }
          if (sessionPayload) {
            const subject = String(sessionPayload.sub || "");
            // Un JWT VALIDE sans `sub` n'identifie personne. Il franchissait
            // pourtant la garde 401 (`apiKey` renseigné, `userId` null) et le
            // handler s'exécutait avec un `userId = null`. Refus explicite.
            if (!subject) {
              return c.json(
                { error: "Session invalide : sujet manquant." },
                401
              );
            }
            // `sub` est l'ID canonique : aucune variante e-mail/pseudonyme
            // n'est acceptée ici, même en mode legacy (une session est
            // toujours émise avec `users.id`).
            const uRows = await sql`
              SELECT tier, is_blocked FROM users
              WHERE id::text = ${subject}::text
              LIMIT 1
            `;
            if (uRows.length > 0) {
              if (uRows[0].is_blocked === true) {
                return c.json(
                  {
                    blocked: true,
                    error:
                      "Ce compte est bloqué. Contactez le support pour demander sa réactivation.",
                  },
                  403
                );
              }
              if (uRows[0].tier) {
                userPlan = normalizeTier(uRows[0].tier);
              }
              currentUserId = subject;
              isSessionJwt = true;
            } else if (!isPublicRoute) {
              // Jeton signé d'un compte disparu : aucun accès.
              return c.json({ error: "Invalid API Key." }, 403);
            }
          }
        }
      } catch (dbErr) {
        // Échec de la base d'authentification : on REFUSE la requête.
        //
        // Avaler cette erreur revenait à laisser passer la requête avec
        // `currentUserId` à null : le garde 401 plus bas teste `!apiKey`, qui est
        // renseigné, donc aucune route privée n'était protégée et le handler
        // s'exécutait sans identité établie. Une panne d'infrastructure ne doit
        // jamais accorder un accès ; on répond 503 pour que l'appelant
        // réessaie, et on n'appelle ni `next()` ni `c.set()`.
        console.error("Auth DB Error in middleware:", dbErr);
        return c.json({ error: "Authentication service unavailable." }, 503);
      }
    }

    // Aucune promotion d'identité depuis `x-user-id` : un en-tête fourni par le
    // client n'est pas une authentification. Les handlers publics qui veulent
    // un spectateur doivent vérifier eux-mêmes le JWT.
    const reqUserId = c.req.header("x-user-id") || c.req.header("X-User-Id");
    if (
      reqUserId &&
      reqUserId !== "system-mai" &&
      currentUserId &&
      reqUserId !== currentUserId
    ) {
      console.warn(
        `[Auth] x-user-id mismatch: header=${reqUserId} vs auth=${currentUserId} — header ignoré`
      );
    }

    // 4. Aucun identifiant et route privée
    if (!apiKey && !currentUserId && !isPublicRoute) {
      return c.json({ error: "Service Unavailable. API Key missing." }, 401);
    }

    // Enregistrer le plan et les infos de contexte
    c.set("userPlan", userPlan);
    c.set("userId", currentUserId);
    c.set("apiKey", currentApiKey);
    c.set("matchedApiKey", matchedApiKey);

    // Réservation atomique du quota de requêtes pour les clés API enregistrées.
    // Le solde est global au compte (cumul de toutes ses clés) et la période est
    // hebdomadaire (lundi 00:00 UTC, reset idempotent par usage_period_start).
    // La place est débitée AVANT le handler : deux requêtes concurrentes ne
    // peuvent plus lire le même solde puis dépasser la limite.
    // Un JWT de session ne consomme pas ce quota.
    let quotaReserved = false;
    if (isRegisteredApiKey && currentUserId && matchedApiKey) {
      const sql = database();
      const { nextResetIso, weekStartStr } = getWeekData();
      const apiBoost = await getUserQuotaBoost(sql, currentUserId, "api");
      const limit = getTierRequestLimit(userPlan) + apiBoost;
      const quota = await reserveApiQuotaOrRefuse(sql, {
        apiKey: matchedApiKey,
        limit,
        userId: currentUserId,
        weekStartStr,
      });

      if (quota.status === "unavailable") {
        // Sans réponse de l'autorité de quota, le handler ne doit JAMAIS être
        // appelé : ni `next()` ni fournisseur. On distingue plus bas le
        // dépassement établi (429) de cette indisponibilité (503).
        console.error(
          "[quota] Contrôle du quota API indisponible:",
          quota.error instanceof Error
            ? quota.error.message
            : String(quota.error)
        );
        return c.json(
          { error: "Quota service unavailable. Please retry later." },
          503
        );
      }

      (c as any).set("requestQuota", {
        apiKey: matchedApiKey,
        limit: quota.limit,
        remaining: quota.status === "reserved" ? quota.remaining : 0,
        used: quota.used,
      });

      if (quota.status === "reserved") {
        quotaReserved = true;
      } else if (!isPublicRoute) {
        if (quota.status === "key_exhausted") {
          return c.json(
            {
              code: "api_key_limit_exceeded",
              error: "Cette clé API a atteint sa limite individuelle.",
              limit: quota.limit,
              remaining: 0,
              used: quota.used,
            },
            429
          );
        }
        return c.json(
          {
            code: "quota_exceeded",
            error: "Quota exceeded for your account.",
            limit,
            remaining: 0,
            resetAt: nextResetIso,
            used: quota.used,
          },
          429
        );
      }
      // Route publique sans place disponible : la requête reste servie au
      // niveau public, sans débit supplémentaire. MAIS l'identité et le forfait
      // déjà posés dans le contexte doivent être EFFACÉS : sinon le handler
      // s'exécutait avec `userId`/`userPlan` complets, gratuitement.
      if (!quotaReserved) {
        userPlan = "Free";
        currentUserId = null;
        matchedApiKey = null;
        isRegisteredApiKey = false;
        (c as any).set("userPlan", userPlan);
        (c as any).set("userId", null);
        (c as any).set("apiKey", null);
        (c as any).set("matchedApiKey", null);
      }
    }

    // Quota des appels API authentifiés par JWT.
    //
    // Le JWT n'était soumis à AUCUN plafond : il suffisait de se connecter au
    // navigateur pour appeler l'API sans consommer de quota. Le compteur est
    // distinct de celui des clés (il n'y a pas de clé à débiter) mais suit le
    // même forfait hebdomadaire et la même majoration éventuelle.
    if (isSessionJwt && currentUserId && !isPublicRoute) {
      try {
        const sql = database();
        const boost = await getUserQuotaBoost(sql, currentUserId, "api");
        const limite = getTierRequestLimit(userPlan) + boost;
        // La fenêtre suit la semaine du forfait (lundi 00:00 UTC) : la clé
        // porte `weekStartStr`, et la durée court jusqu'à la remise à zéro.
        const { nextResetIso, weekStartStr } = getWeekData();
        const fenetre = Math.max(
          60_000,
          new Date(nextResetIso).getTime() - Date.now()
        );
        const autorise = await rateLimitShared(
          `api-jwt:${currentUserId}:${weekStartStr}`,
          limite,
          fenetre
        );
        if (!autorise) {
          return c.json(
            {
              code: "quota_exceeded",
              error: "Quota exceeded for your account.",
              limit: limite,
              remaining: 0,
              resetAt: nextResetIso,
            },
            429
          );
        }
      } catch (quotaErr) {
        console.error("[quota] Contrôle du quota JWT indisponible:", quotaErr);
        return c.json(
          { error: "Quota service unavailable. Please retry later." },
          503
        );
      }
    }

    let handlerError: unknown = null;
    try {
      await next();
    } catch (error) {
      // Le handler a levé : sa réservation doit être rendue avant de propager.
      handlerError = error;
    }

    const latency = Date.now() - startTime;
    const status = handlerError ? 500 : c.res.status;
    const endpoint = c.req.path;
    const method = c.req.method;

    // Log-usage & libération éventuelle de la réservation.
    // La réservation reste comptée sur un succès ; elle est rendue si le
    // handler a échoué, ou s'il a débité lui-même le coût complet (images).
    const isExcludedRoute =
      path.startsWith("/v1/devices") ||
      path === "/v1/status" ||
      path === "/status";
    if (!isExcludedRoute && isRegisteredApiKey) {
      try {
        const sql = database();
        const effectiveKeyToLog = matchedApiKey || apiKey;

        const handlerDebited = Boolean(
          (c as any).get?.("quotaDebitedByHandler")
        );
        // Une réponse 201/204 est un succès : la réservation doit rester
        // comptée. Seul un statut >= 400 (ou une exception) est remboursé.
        if (
          quotaReserved &&
          shouldReleaseQuota({ handlerDebited, handlerError, status })
        ) {
          await releaseApiRequestQuota(sql, effectiveKeyToLog as string);
        }

        await sql`
          INSERT INTO mprojects_api_logs (api_key, endpoint, method, status_code, latency_ms)
          VALUES (${effectiveKeyToLog}::text, ${endpoint}::text, ${method}::text, ${status}::integer, ${latency}::integer)
        `;
      } catch (err) {
        console.error("Erreur logging API & mise à jour quota:", err);
      }
    }

    if (handlerError) {
      throw handlerError;
    }
  });
}
