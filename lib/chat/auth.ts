import { checkBotId } from "botid/server";
import { errorResponse } from "@/lib/api/error-response";
import {
  type CanonicalTier,
  isPaidTier,
  parseCanonicalTier,
} from "@/lib/auth/plan";
import type { MaiUser } from "@/lib/auth/session";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";
import {
  getWeeklyAiTokenUsage,
  releaseWeeklyTokenUsage,
  reserveWeeklyTokenUsage,
} from "@/lib/db/queries/chats";
import { getPersistedTier } from "@/lib/db/users";
import { isDevPreviewEnabled, isDevPreviewUserId } from "@/lib/dev/preview";
import { ChatbotError } from "@/lib/errors";
import { getClientIp } from "@/lib/net/client-ip";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import {
  type ChatRateLimitScope,
  checkIpRateLimit,
  RateLimitUnavailableError,
} from "@/lib/ratelimit";

export type ChatAuth = {
  sessionToken: string;
  maiUser: MaiUser;
  userId: string;
  isFreeUser: boolean;
};

// Résolution du tier : la valeur persistée dans users.tier (ligne dont
// users.id correspond à l'identifiant canonique de l'utilisateur authentifié)
// fait autorité et écrase tout tier obsolète porté par le JWT ou un cache.
// Exception : ligne users ABSENTE (compte créé côté plateforme sans miroir
// local — connexion API/CLI, compte antérieur à la table). Le JWT est vérifié
// cryptographiquement et son tier est rafraîchi depuis /usage : il reste la
// meilleure source disponible, et un refus ferme bloquerait des abonnés
// payants légitimes (bug « L'accès à Agent requiert un forfait valide »).
// En revanche, tier inconnu (invalid) ou base injoignable (unavailable)
// restent des échecs fermes : le tier du jeton ne les compense pas.
export async function resolveAuthoritativeTier(params: {
  userId: string | null | undefined;
}): Promise<
  | { ok: true; tier: string }
  | { ok: false; reason: "missing" | "invalid" | "unavailable" }
> {
  const result = await getPersistedTier({ userId: params.userId });
  if (result.ok) {
    return result;
  }
  return result;
}

export async function authenticateChatRequest(): Promise<{
  auth?: ChatAuth;
  error?: "forbidden" | "unauthorized";
  tierFailure?: "missing" | "invalid" | "unavailable";
}> {
  const [botIdResult, sessionToken, maiUser] = await Promise.all([
    // Diagnostic : une panne du module botid (réseau, runtime) ne doit plus se
    // confondre avec un vrai refus bot — l'échec est tracé, puis traité comme
    // « non classé » pour ne pas fabriquer un access_denied fantôme. Un vrai
    // bot reste bloqué par isBot. En mode Aperçu Dev local, BotID est ignoré.
    isDevPreviewEnabled()
      ? Promise.resolve(null)
      : checkBotId().catch((botIdError: unknown) => {
          console.warn(
            "[chat-auth] botid_check_failed code=unavailable",
            botIdError instanceof Error ? botIdError.message : ""
          );
          return null;
        }),
    getMaiSessionToken(),
    getMaiUser(),
  ]);

  if (botIdResult?.isBot) {
    console.warn("[chat-auth] rejected guard=botid code=access_denied");
    return { error: "forbidden" };
  }

  if (!sessionToken || !maiUser) {
    return { error: "unauthorized" };
  }

  const userId = maiUser.id || maiUser.email;
  const tierResult = await resolveAuthoritativeTier({ userId });

  let authoritativeTier: string;
  if (tierResult.ok) {
    authoritativeTier = tierResult.tier;
  } else if (tierResult.reason === "missing") {
    // Ligne users absente : repli sur le tier de la session vérifiée. Un tier
    // de session non canonique reste un refus ferme (jamais de privilège
    // implicite dérivé d'une valeur inconnue).
    const sessionTier = parseCanonicalTier(maiUser.tier);
    if (!sessionTier) {
      return { error: "unauthorized", tierFailure: "invalid" };
    }
    console.warn("[chat-auth] tier_source=session code=users_row_missing");
    authoritativeTier = sessionTier;
  } else {
    // Tier inconnu/invalide ou base injoignable : refus ferme remonté à
    // l'appelant (plan_required explicite, jamais de privilèges implicites).
    return { error: "unauthorized", tierFailure: tierResult.reason };
  }

  const canonicalTier = parseCanonicalTier(authoritativeTier) ?? "free";
  const maiUserWithAuthoritativeTier: MaiUser = {
    ...maiUser,
    limit: getTierChatWeeklyLimit(canonicalTier),
    tier: authoritativeTier,
  };

  return {
    auth: {
      isFreeUser: !isPaidTier(authoritativeTier),
      maiUser: maiUserWithAuthoritativeTier,
      sessionToken,
      userId,
    },
  };
}

/**
 * Résout le forfait effectif en privilégiant `users.tier` sur le JWT (même règle
 * que `authenticateChatRequest`, sans BotID pour les routes `requireUser()`).
 * Fail-closed si le forfait en base est invalide ou si la base est injoignable.
 */
export async function resolveEffectiveUserTier(maiUser: {
  email?: string | null;
  id?: string | null;
  tier?: string | null;
}): Promise<
  { ok: true; tier: CanonicalTier } | { ok: false; response: Response }
> {
  const userId = maiUser.id || maiUser.email || "";
  if (isDevPreviewEnabled() && isDevPreviewUserId(userId)) {
    return { ok: true, tier: parseCanonicalTier(maiUser.tier) ?? "max" };
  }

  const tierResult = await resolveAuthoritativeTier({ userId });
  if (tierResult.ok) {
    const canonical = parseCanonicalTier(tierResult.tier);
    if (canonical) {
      return { ok: true, tier: canonical };
    }
    return {
      ok: false,
      response: errorResponse("plan_required", {
        message:
          "Le forfait enregistré pour ce compte est inconnu ou invalide.",
      }),
    };
  }
  if (tierResult.reason === "missing") {
    const sessionTier = parseCanonicalTier(maiUser.tier);
    if (sessionTier) {
      return { ok: true, tier: sessionTier };
    }
    return {
      ok: false,
      response: errorResponse("plan_required", {
        message: "Le forfait de session est inconnu ou invalide.",
      }),
    };
  }
  return {
    ok: false,
    response:
      tierResult.reason === "unavailable"
        ? errorResponse("service_unavailable", {
            message:
              "Impossible de vérifier votre forfait pour le moment. Veuillez réessayer.",
          })
        : errorResponse("plan_required", {
            message: "Le forfait enregistré pour ce compte est invalide.",
          }),
  };
}

export function weeklyQuotaExceeded(maiUser: MaiUser): boolean {
  return maiUser.tokensUsed >= maiUser.limit;
}

/**
 * S-01 : Vérifie le quota hebdomadaire directement sur `weekly_usage` en base.
 * Le chemin rapide de `resolveMaiSession` n'embarquant ni `tokensUsed` réel
 * ni `limit` à jour dans le JWT, les routes IA interactives contrôlent
 * l'usage réel en base et refusent (fail-closed 503) si la lecture échoue.
 */
export async function enforceWeeklyTokenQuota(params: {
  tier: string;
  userId: string;
  tokensUsedHint?: number;
  resetAt?: string | null;
  message?: string;
  upgradeUrl?: string;
}): Promise<Response | null> {
  const canonicalTier = parseCanonicalTier(params.tier) ?? "free";
  const limit = getTierChatWeeklyLimit(canonicalTier);

  if (
    params.tokensUsedHint !== undefined &&
    limit > 0 &&
    params.tokensUsedHint >= limit
  ) {
    return errorResponse("quota_exceeded", {
      details: {
        limit,
        ...(params.resetAt ? { resetAt: params.resetAt } : {}),
        ...(params.upgradeUrl ? { upgradeUrl: params.upgradeUrl } : {}),
        used: params.tokensUsedHint,
      },
      message:
        params.message ??
        "Votre limite hebdomadaire de tokens est atteinte. Consultez la page des forfaits mAI pour continuer.",
    });
  }

  // Le profil synthétique d'Aperçu Dev n'a pas de ligne Neon associée.
  if (isDevPreviewEnabled() && isDevPreviewUserId(params.userId)) {
    return null;
  }

  const used = await getWeeklyAiTokenUsage({ userId: params.userId });
  if (used === null) {
    return errorResponse("service_unavailable", {
      message:
        "Impossible de vérifier votre quota hebdomadaire pour le moment. Veuillez réessayer.",
    });
  }

  if (limit > 0 && used >= limit) {
    return errorResponse("quota_exceeded", {
      details: {
        limit,
        ...(params.resetAt ? { resetAt: params.resetAt } : {}),
        ...(params.upgradeUrl ? { upgradeUrl: params.upgradeUrl } : {}),
        used,
      },
      message:
        params.message ??
        "Votre limite hebdomadaire de tokens est atteinte. Consultez la page des forfaits mAI pour continuer.",
    });
  }

  return null;
}

/**
 * C-19 : Réserve atomiquement les jetons avant l'appel fournisseur et retourne
 * une fonction de libération idempotente à appeler en cas d'échec ou d'annulation.
 */
export type WeeklyTokenQuotaReservation =
  | {
      markCommitted: () => void;
      release: () => Promise<void>;
      reservedTokens: number;
      response: null;
    }
  | {
      markCommitted: () => void;
      release: () => Promise<void>;
      reservedTokens: 0;
      response: Response;
    };

export async function reserveWeeklyTokenQuota(params: {
  tier: string;
  userId: string;
  reserveTokens: number;
  tokensUsedHint?: number;
  resetAt?: string | null;
  message?: string;
  upgradeUrl?: string;
}): Promise<WeeklyTokenQuotaReservation> {
  const noop = async () => undefined;
  const noopCommit = () => undefined;
  const canonicalTier = parseCanonicalTier(params.tier) ?? "free";
  const limit = getTierChatWeeklyLimit(canonicalTier);

  if (
    params.tokensUsedHint !== undefined &&
    limit > 0 &&
    params.tokensUsedHint >= limit
  ) {
    return {
      markCommitted: noopCommit,
      release: noop,
      reservedTokens: 0,
      response: errorResponse("quota_exceeded", {
        details: {
          limit,
          ...(params.resetAt ? { resetAt: params.resetAt } : {}),
          ...(params.upgradeUrl ? { upgradeUrl: params.upgradeUrl } : {}),
          used: params.tokensUsedHint,
        },
        message:
          params.message ??
          "Votre limite hebdomadaire de tokens est atteinte. Consultez la page des forfaits mAI pour continuer.",
      }),
    };
  }

  if (isDevPreviewEnabled() && isDevPreviewUserId(params.userId)) {
    return {
      markCommitted: noopCommit,
      release: noop,
      reservedTokens: 0,
      response: null,
    };
  }

  const reservation = await reserveWeeklyTokenUsage({
    limit,
    reserveTokens: params.reserveTokens,
    userId: params.userId,
  });

  if (reservation.allowed === null) {
    return {
      markCommitted: noopCommit,
      release: noop,
      reservedTokens: 0,
      response: errorResponse("service_unavailable", {
        message:
          "Impossible de vérifier votre quota hebdomadaire pour le moment. Veuillez réessayer.",
      }),
    };
  }

  if (!reservation.allowed) {
    return {
      markCommitted: noopCommit,
      release: noop,
      reservedTokens: 0,
      response: errorResponse("quota_exceeded", {
        details: {
          limit,
          ...(params.resetAt ? { resetAt: params.resetAt } : {}),
          ...(params.upgradeUrl ? { upgradeUrl: params.upgradeUrl } : {}),
          used: reservation.used,
        },
        message:
          params.message ??
          "Votre limite hebdomadaire de tokens est atteinte. Consultez la page des forfaits mAI pour continuer.",
      }),
    };
  }

  let settled = false;
  const markCommitted = () => {
    settled = true;
  };
  const release = async () => {
    if (settled || reservation.reservedTokens <= 0) {
      return;
    }
    settled = true;
    await releaseWeeklyTokenUsage({
      reservedTokens: reservation.reservedTokens,
      userId: params.userId,
    });
  };

  return {
    markCommitted,
    release,
    reservedTokens: reservation.reservedTokens,
    response: null,
  };
}

export async function enforceChatRateLimit(
  request: Request,
  userId: string,
  scope: ChatRateLimitScope = "chat"
): Promise<void> {
  try {
    await checkIpRateLimit(getClientIp(request.headers), userId, scope);
  } catch (error) {
    // En production, l'absence de Redis ne bascule plus sur un seau mémoire
    // par instance (quota multiplié par N). Le chat IA répond 503.
    if (error instanceof RateLimitUnavailableError) {
      throw new ChatbotError("offline:chat", "rate_limit_unavailable", {
        messageOverride:
          "Le service de limitation du chat est momentanément indisponible. Réessayez dans quelques minutes.",
        statusCode: 503,
      });
    }
    throw error;
  }
}
