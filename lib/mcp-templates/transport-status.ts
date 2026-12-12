import { isSupportedMcpOAuthTemplateId } from "./oauth-allowlist";
import type {
  McpTemplateActivation,
  McpTemplateAuthType,
  McpTemplateTransport,
} from "./types";

export interface McpAvailabilityInfo {
  badgeLabel: string;
  badgeTone: "success" | "warning" | "destructive";
  reason: string | null;
  supported: boolean;
  transportLabel: string;
}

export function formatMcpTransportLabel(
  transport: McpTemplateTransport
): string {
  switch (transport) {
    case "http":
      return "HTTP distant";
    case "sse":
      return "SSE distant";
    case "stdio":
      return "stdio local";
    case "websocket":
      return "WebSocket";
  }
}

/**
 * Traduit le couple `(transport, activation)` d'un modèle MCP en statut
 * explicite affiché AVANT toute tentative d'installation.
 * La validation serveur (/api/mcp/templates/install, /oauth/connect et
 * lib/mcp/policy) reste souveraine ; cet assistant évite seulement de présenter
 * comme installable un connecteur qui sera systématiquement refusé.
 */
export function getMcpTemplateAvailability(template: {
  activation: McpTemplateActivation;
  authType?: McpTemplateAuthType | string;
  id?: string;
  transport: McpTemplateTransport;
}): McpAvailabilityInfo {
  const transportLabel = formatMcpTransportLabel(template.transport);

  if (template.transport === "websocket") {
    return {
      badgeLabel: "WebSocket non supporté",
      badgeTone: "destructive",
      reason:
        "Le transport WebSocket n'est pas encore pris en charge par le client MCP.",
      supported: false,
      transportLabel,
    };
  }

  if (
    template.activation === "requires_oauth_flow" ||
    (template.authType === "oauth2" &&
      template.id !== undefined &&
      !isSupportedMcpOAuthTemplateId(template.id))
  ) {
    return {
      badgeLabel: "OAuth bientôt",
      badgeTone: "warning",
      reason:
        "Cette intégration exige un flux OAuth 2.0 interactif qui n'est pas encore activé.",
      supported: false,
      transportLabel,
    };
  }

  if (
    template.activation === "requires_vetted_stdio" ||
    template.transport === "stdio"
  ) {
    return {
      badgeLabel: "stdio désactivé",
      badgeTone: "warning",
      reason:
        "L'exécution locale stdio est désactivée par défaut par la politique serveur.",
      supported: false,
      transportLabel,
    };
  }

  if (template.authType === "oauth2") {
    return {
      badgeLabel: "OAuth 2.0",
      badgeTone: "success",
      reason: null,
      supported: true,
      transportLabel,
    };
  }

  return {
    badgeLabel: "Prêt",
    badgeTone: "success",
    reason: null,
    supported: true,
    transportLabel,
  };
}
