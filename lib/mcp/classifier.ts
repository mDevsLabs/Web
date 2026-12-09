import type {
  McpActionType,
  McpApprovalPolicy,
  McpToolAnnotations,
} from "./types";

/**
 * Classification d'un outil MCP.
 *
 * Le nom et la description ne sont pas une preuve : `lookup` ou `query_db`
 * pouvaient être classés « read » et auto-exécutés. Les annotations MCP
 * priment ; à défaut d'annotation prouvant la lecture seule, l'outil est
 * classé « other » (et donc soumis à approbation).
 */
export function classifyToolAction(
  toolName: string,
  description?: string,
  annotations?: McpToolAnnotations
): McpActionType {
  if (annotations?.destructiveHint === true) {
    return "delete";
  }
  if (annotations?.readOnlyHint === false) {
    // Le serveur déclare explicitement que l'outil modifie l'état.
    return "write";
  }
  const normalized = `${toolName} ${description ?? ""}`.toLowerCase();

  // 1. Suppression / Destructif
  if (
    /delete|remove|drop|destroy|purge|truncate|unlink|erase|cancel|revoke/.test(
      normalized
    )
  ) {
    return "delete";
  }

  // 2. Écriture / Modification / Création
  if (
    /create|write|update|insert|modify|patch|set|add|push|append|edit|post|save|send|publish/.test(
      normalized
    )
  ) {
    return "write";
  }

  // 3. Exécution de commande ou de script
  if (
    /execute|run|eval|exec|bash|shell|command|invoke|trigger/.test(normalized)
  ) {
    return "execute";
  }

  // 4. Lecture / Consultation — uniquement si le serveur a PROUVÉ la lecture seule.
  if (
    annotations?.readOnlyHint === true &&
    /get|list|read|fetch|search|find|query|describe|inspect|view|show|check/.test(
      normalized
    )
  ) {
    return "read";
  }

  // Inconnu : fail-closed, jamais une lecture présumée.
  return "other";
}

/**
 * Détermine si un outil MCP nécessite l'approbation explicite de l'utilisateur
 * en fonction de la politique configurée pour le serveur.
 */
export function needsApproval(
  policy: McpApprovalPolicy,
  actionType: McpActionType,
  annotations?: McpToolAnnotations
): boolean {
  // Une surcharge « always_allow » ne peut jamais couvrir un outil dont la
  // lecture seule n'est pas prouvée par le serveur.
  if (annotations?.destructiveHint === true) {
    return true;
  }
  if (policy === "always_allow") {
    return actionType !== "read";
  }
  if (policy === "ask_permission") {
    return true;
  }
  if (policy === "write_only") {
    return actionType !== "read";
  }
  return true;
}
