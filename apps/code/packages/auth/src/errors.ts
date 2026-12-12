/**
 * Traduction en français des erreurs HTTP retournées par les endpoints mAI Code.
 */
export interface MaiApiErrorInfo {
  readonly status: number
  readonly code: string
  readonly message: string
  readonly requiresRelogin: boolean
  readonly quotaExhausted: boolean
}

function formatResetDateFr(resetAt: unknown): string | undefined {
  if (typeof resetAt !== "string" || !resetAt.trim()) return undefined
  const parsed = new Date(resetAt)
  if (Number.isNaN(parsed.getTime())) return undefined
  return parsed.toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  })
}

export interface FormatMaiHttpErrorOptions {
  /** Distinction entre appels d'authentification anonymes et routes de session protégées. */
  readonly context?: "session" | "auth"
}

export function formatMaiHttpError(
  status: number,
  payload?: unknown,
  fallbackMessage?: string,
  options?: FormatMaiHttpErrorOptions,
): MaiApiErrorInfo {
  const data =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {}

  const errObj =
    data.error && typeof data.error === "object" && !Array.isArray(data.error)
      ? (data.error as Record<string, unknown>)
      : {}

  const rawCode =
    typeof errObj.code === "string"
      ? errObj.code
      : typeof data.code === "string"
        ? data.code
        : ""

  const rawMessage =
    typeof errObj.message === "string"
      ? errObj.message
      : typeof data.error === "string"
        ? data.error
        : typeof data.message === "string"
          ? data.message
          : ""

  if (rawCode === "invalid_credentials") {
    return {
      status: status || 401,
      code: "invalid_credentials",
      message: rawMessage || fallbackMessage || "Identifiants mAI invalides.",
      requiresRelogin: false,
      quotaExhausted: false,
    }
  }

  if (options?.context === "auth" && (status === 401 || rawCode === "auth_required")) {
    if (rawCode === "auth_required") {
      return {
        status: 401,
        code: "auth_required",
        message:
          "L'endpoint /api/code n'est pas encore déployé ou exempté du middleware sur ce serveur (HTTP 401 auth_required). Déployez app/api/code et lib/security/proxy-policy.ts ou configurez MAI_CODE_API_BASE.",
        requiresRelogin: false,
        quotaExhausted: false,
      }
    }
    return {
      status: 401,
      code: rawCode || "invalid_credentials",
      message: rawMessage || fallbackMessage || "Identifiants mAI ou code de vérification invalide.",
      requiresRelogin: false,
      quotaExhausted: false,
    }
  }

  if (status === 401 || rawCode === "authentication_required" || rawCode === "invalid_token" || rawCode === "auth_required") {
    return {
      status: 401,
      code: rawCode || "authentication_required",
      message:
        rawMessage ||
        "Votre session mAI a expiré ou est invalide. Veuillez vous reconnecter à votre compte mAI.",
      requiresRelogin: true,
      quotaExhausted: false,
    }
  }

  if (status === 403 || rawCode === "model_access_denied") {
    return {
      status: 403,
      code: rawCode || "model_access_denied",
      message:
        rawMessage ||
        "Ce modèle n'est pas inclus dans votre forfait mAI actuel. Sélectionnez un autre modèle mAI ou mettez votre forfait à niveau.",
      requiresRelogin: false,
      quotaExhausted: false,
    }
  }

  if (status === 429 || rawCode === "quota_exceeded" || rawCode === "rate_limited") {
    const quotaExhausted =
      rawCode === "quota_exceeded" ||
      rawMessage.toLowerCase().includes("quota") ||
      typeof data.resetAt === "string"
    const resetLabel = formatResetDateFr(data.resetAt)
    const quotaSuffix = resetLabel ? ` Prochaine réinitialisation : ${resetLabel}.` : ""
    return {
      status: 429,
      code: rawCode || (quotaExhausted ? "quota_exceeded" : "rate_limited"),
      message:
        rawMessage ||
        (quotaExhausted
          ? `Quota hebdomadaire mAI épuisé.${quotaSuffix} Aucun fournisseur alternatif n'est activé.`
          : "Limite de requêtes atteinte. Patientez quelques instants avant de réessayer."),
      requiresRelogin: false,
      quotaExhausted,
    }
  }

  if (status === 503) {
    return {
      status: 503,
      code: rawCode || "service_unavailable",
      message:
        rawMessage || "Le service mAI est temporairement indisponible. Réessayez dans un instant.",
      requiresRelogin: false,
      quotaExhausted: false,
    }
  }

  return {
    status,
    code: rawCode || "mai_api_error",
    message:
      rawMessage ||
      fallbackMessage ||
      `Erreur du serveur mAI (HTTP ${status || 500}).`,
    requiresRelogin: false,
    quotaExhausted: false,
  }
}
