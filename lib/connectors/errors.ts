/**
 * Messages d'erreur actionnables en français (vouvoiement) pour les connecteurs.
 * Aucun message brut fournisseur ni détail sensible ne transite ici.
 */

export type ConnectorErrorCode =
  | "connector_disabled"
  | "oauth_unconfigured"
  | "vault_unconfigured"
  | "reconnect_required"
  | "rate_limited"
  | "scope_missing"
  | "upstream_unavailable"
  | "invalid_request"
  | "not_connected"
  | "quota_exceeded";

export function connectorErrorMessage(
  code: ConnectorErrorCode,
  label: string,
  extra?: { retryAfterSeconds?: number }
): string {
  switch (code) {
    case "connector_disabled":
      return `Le connecteur ${label} est temporairement désactivé.`;
    case "oauth_unconfigured":
      return `La connexion OAuth ${label} n'est pas encore configurée sur cette instance. Vous pouvez utiliser un jeton personnel si le service le propose.`;
    case "vault_unconfigured":
      return "Le coffre de secrets n'est pas configuré sur cette instance. Contactez l'administrateur avant de connecter un service.";
    case "reconnect_required":
      return `Votre session ${label} a expiré ou a été révoquée. Veuillez reconnecter votre compte dans Outils → Plugins.`;
    case "rate_limited": {
      const wait = extra?.retryAfterSeconds;
      if (wait && wait > 0) {
        return `${label} limite temporairement les requêtes. Réessayez dans environ ${Math.ceil(wait)} s.`;
      }
      return `${label} limite temporairement les requêtes. Réessayez dans quelques instants.`;
    }
    case "scope_missing":
      return `Votre connexion ${label} ne dispose pas des autorisations nécessaires pour cette action. Activez le service concerné dans la fiche du connecteur.`;
    case "upstream_unavailable":
      return `${label} est momentanément indisponible. Les autres fonctionnalités restent accessibles.`;
    case "invalid_request":
      return `La demande envoyée à ${label} n'a pas pu être traitée. Vérifiez les paramètres et réessayez.`;
    case "not_connected":
      return `${label} n'est pas connecté à votre compte. Rendez-vous dans Outils → Plugins pour le relier.`;
    case "quota_exceeded":
      return `Le quota d'indexation ${label} de votre forfait est atteint.`;
  }
}

export function translateHttpStatusToConnectorError(
  status: number | undefined,
  label: string,
  retryAfterHeader?: string | null
): { code: ConnectorErrorCode; message: string; retryAfterSeconds?: number } {
  if (status === 429) {
    const parsed = retryAfterHeader ? Number(retryAfterHeader) : Number.NaN;
    const retryAfterSeconds =
      Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 3600) : 60;
    return {
      code: "rate_limited",
      message: connectorErrorMessage("rate_limited", label, {
        retryAfterSeconds,
      }),
      retryAfterSeconds,
    };
  }
  if (status === 401) {
    return {
      code: "reconnect_required",
      message: connectorErrorMessage("reconnect_required", label),
    };
  }
  if (status === 403) {
    return {
      code: "scope_missing",
      message: connectorErrorMessage("scope_missing", label),
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      code: "upstream_unavailable",
      message: connectorErrorMessage("upstream_unavailable", label),
    };
  }
  return {
    code: "invalid_request",
    message: connectorErrorMessage("invalid_request", label),
  };
}
