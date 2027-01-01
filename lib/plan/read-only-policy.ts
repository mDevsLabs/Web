import type { RegisteredAgentTool } from "@/lib/agent/types";

/**
 * Politique serveur stricte de lecture seule pour le mode Plan (Q10 & Q11).
 *
 * Plan ne peut exécuter AUCUNE mutation externe, AUCUNE écriture mémoire,
 * AUCUNE génération de média (image/audio) et AUCUNE exécution de code
 * (même Pyodide navigateur). Ce filtre s'applique côté serveur AVANT la
 * sélection d'outils ET au contrôleur d'exécution (double garde).
 */

export const PLAN_FORBIDDEN_TOOL_IDS: ReadonlySet<string> = new Set([
  "manage_memory",
  "memory",
  "generate_image",
  "imageGenerate",
  "generate_audio",
  "audioGenerate",
  "audioPodcast",
  "code_execution",
  "codeExecution",
  "attach_to_project",
  "updateAccountProfile",
  "updateProfilePicture",
  "createGithubIssue",
  "commentGithubIssue",
  "createGithubPullRequest",
]);

/**
 * Outils natifs explicitement autorisés en mode Plan Cloud :
 * - lecture de fichiers, bibliothèque et projet ;
 * - recherche web et lecture d'URL ;
 * - questions structurées à l'utilisateur ;
 * - utilitaires de calcul/date ;
 * - création d'artefact/livrable de planification dans la conversation.
 */
export const PLAN_ALLOWED_INTERNAL_TOOL_IDS: ReadonlySet<string> = new Set([
  "search_web",
  "read_url",
  "read_file",
  "list_library_files",
  "read_library_file",
  "get_project_context",
  "list_project_files",
  "read_project_file",
  "ask_user",
  "calculator",
  "date_time",
  "convert_units",
  "text_stats",
  "fetch_rss",
  "search_workspace",
  "suggest_followups",
  "create_artifact",
  "tasks",
]);

export function isToolAllowedInPlanMode(tool: RegisteredAgentTool): boolean {
  if (PLAN_FORBIDDEN_TOOL_IDS.has(tool.id)) {
    return false;
  }

  // Exception contrôlée : création du livrable/artefact Markdown dans la
  // conversation Plan uniquement (aucune mutation externe ni disque).
  if (tool.id === "create_artifact") {
    return true;
  }

  // Double garde sur les métadonnées de permission : toute opération
  // destructive, mutatrice ou explicitement non lecture seule est refusée.
  if (tool.permissions.destructive === true) {
    return false;
  }
  if (tool.permissions.readOnly === false) {
    return false;
  }
  if (tool.permissions.impact && tool.permissions.impact !== "read") {
    return false;
  }

  if (PLAN_ALLOWED_INTERNAL_TOOL_IDS.has(tool.id)) {
    return true;
  }

  if (
    tool.category === "plugins" ||
    tool.category === "mcp" ||
    tool.category === "web" ||
    tool.category === "files" ||
    tool.category === "library" ||
    tool.category === "project"
  ) {
    return true;
  }

  return false;
}

export function filterToolsForPlanMode(
  tools: readonly RegisteredAgentTool[]
): RegisteredAgentTool[] {
  return tools.filter(isToolAllowedInPlanMode);
}
