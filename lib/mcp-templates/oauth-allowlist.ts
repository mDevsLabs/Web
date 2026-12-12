/**
 * Liste blanche partagée (client + serveur) des modèles MCP dont le flux
 * OAuth 2.0 interactif est câblé et vérifié.
 *
 * Tout autre modèle OAuth du catalogue reste explicitement refusé jusqu'à
 * son intégration et sa validation SSRF/PKCE côté serveur.
 */
export const SUPPORTED_MCP_OAUTH_TEMPLATE_IDS = ["linear", "sentry"] as const;

export type SupportedMcpOAuthTemplateId =
  (typeof SUPPORTED_MCP_OAUTH_TEMPLATE_IDS)[number];

export function isSupportedMcpOAuthTemplateId(
  templateId: string | null | undefined
): templateId is SupportedMcpOAuthTemplateId {
  if (!templateId) {
    return false;
  }
  return (SUPPORTED_MCP_OAUTH_TEMPLATE_IDS as readonly string[]).includes(
    templateId
  );
}
