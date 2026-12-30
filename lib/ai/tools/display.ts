import { getAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { unwrapAgentToolOutput } from "@/lib/agent/types";
import { mcpHashedToolLabel } from "@/lib/mcp/provider-tool-label";
import { getPluginByToolId } from "@/lib/plugins/core/catalog";

/**
 * Libellés français unifiés pour les outils Chat (`TOOL_IDS`), Agent
 * (`AGENT_TOOL_CATALOG`), plugins et MCP. Source unique partagée entre les
 * cartes d'outils, le bandeau récapitulatif d'un message et les tests.
 */
export const TOOL_FRIENDLY_NAMES: Record<string, string> = {
  // Outils natifs Chat (`lib/ai/tools/ids.ts`)
  askUser: "Questions à l'utilisateur",
  audioGenerate: "Synthèse vocale",
  audioPodcast: "Podcast dual-voice",
  calculator: "Calculatrice",
  calendarReminder: "Rappel d'agenda",
  codeExecution: "Exécution de code",
  createDocument: "Création de document",
  cryptoTools: "Outils crypto & dev",
  currencyConverter: "Convertisseur de devises",
  dateTime: "Date & fuseau horaire",
  documentParser: "Analyse de document",
  editDocument: "Modification de document",
  generateChart: "Génération de graphique",
  generateDiagram: "Génération de diagramme",
  getAccountProfile: "Mon profil",
  getAccountUsage: "Consommation & forfait",
  getConversationsByDate: "Conversations par date",
  getUsageStats: "Analyse des statistiques",
  fetchRss: "Lecture de flux RSS",
  listAgents: "Liste des agents",
  listNotifications: "Notifications",
  listPlanning: "Liste des planifications",
  listSearchAlerts: "Alertes de veille",
  listSkills: "Liste des Skills",
  managePlanning: "Gestion de planification",
  manageSearchAlerts: "Gestion des veilles",
  quizzlyCreateQuiz: "Création de quiz Quizzly",
  quizzlyProfile: "Profil Quizzly",
  quizzlyQuests: "Quêtes Quizzly",
  quizzlyStats: "Statistiques Quizzly",
  searchWorkspace: "Recherche dans mAI",
  textStats: "Statistiques de texte",
  vibeAnalytics: "Analytics Vibe",
  vibeCreatePost: "Publication sur Vibe",
  vibeInteract: "Interaction Vibe",
  vibeSearch: "Recherche Vibe",
  vibeSendMessage: "Message privé Vibe",
  vibeStats: "Statistiques Vibe",
  get_account_usage: "Consommation & forfait",
  get_usage_stats: "Statistiques d'activité",
  list_agents: "Liste des agents",
  list_notifications: "Notifications",
  list_planning: "Planifications",
  list_search_alerts: "Alertes de veille",
  list_skills: "Skills",
  manage_planning: "Gestion planification",
  manage_search_alerts: "Gestion veilles",
  quizzly_create_quiz: "Création de quiz Quizzly",
  quizzly_profile: "Profil Quizzly",
  quizzly_quests: "Quêtes Quizzly",
  quizzly_stats: "Statistiques Quizzly",
  vibe_analytics: "Analytics Vibe",
  vibe_create_post: "Publication Vibe",
  vibe_interact: "Interaction Vibe",
  vibe_search: "Recherche Vibe",
  vibe_send_message: "Message privé Vibe",
  vibe_stats: "Statistiques Vibe",
  getWeather: "Météo en direct",
  imageGenerate: "Génération d'image",
  memory: "Mémoire utilisateur",
  note: "Création de note",
  qrCodeGenerator: "Générateur de QR Code",
  quizzly: "Quiz interactif",
  readUrl: "Lecture de page Web",
  requestSuggestions: "Suggestions de modifications",
  searchArxiv: "Recherche arXiv (Sciences)",
  searchGithub: "Recherche GitHub",
  updateAccountProfile: "Modification du profil",
  updateDocument: "Mise à jour du document",
  updateProfilePicture: "Photo de profil",
  webCapture: "Capture d'écran Web",
  webSearch: "Recherche Web",
  maiMusic: "mAI Music",
  unitFormatConverter: "Convertisseur d'unités & formats",
  devToolbox: "Boîte à outils Dev",
  dataTableAnalyzer: "Analyse de tableaux JSON/CSV",
  markdownToolbox: "Boîte à outils Markdown",
  httpNetworkToolbox: "Outils HTTP & réseau",
  schemaFormatToolbox: "Schémas & formats (YAML/TOML/TS)",
  designColorTools: "Couleurs & contraste WCAG",
  financeCalculator: "Calculatrice financière",
  mai_music: "mAI Music",
  unit_format_converter: "Convertisseur d'unités & formats",
  dev_toolbox: "Boîte à outils Dev",
  data_table_analyzer: "Analyse de tableaux JSON/CSV",
  markdown_toolbox: "Boîte à outils Markdown",
  http_network_toolbox: "Outils HTTP & réseau",
  schema_format_toolbox: "Schémas & formats (YAML/TOML/TS)",
  design_color_tools: "Couleurs & contraste WCAG",
  finance_calculator: "Calculatrice financière",

  // Équivalents snake_case émis par le mode Agent (`lib/agent/tools/catalog.ts`)
  ask_user: "Question à l'utilisateur",
  attach_to_project: "Ajout au projet",
  create_artifact: "Création de livrable",
  export_deliverable: "Export de livrable",
  generate_audio: "Synthèse vocale",
  generate_image: "Génération d'image",
  manage_memory: "Mémoire utilisateur",
  read_file: "Lecture de fichier",
  read_url: "Lecture de page web",
  search_web: "Recherche Web",
  tasks: "Planification des tâches",
};

export type ToolDisplayCategory = "native" | "agent" | "plugin" | "mcp";

export type ToolSummaryStatus =
  "running" | "waiting_approval" | "done" | "denied" | "error";

export type ToolSummaryPartInput = {
  [key: string]: unknown;
  approval?: { approved?: boolean; id?: string };
  errorText?: string;
  output?: unknown;
  state?: string;
  toolCallId?: string;
  toolName?: string;
  type: string;
};

export type SummarizedToolCall = {
  anchorIds: string[];
  category: ToolDisplayCategory;
  count: number;
  label: string;
  pluginName?: string;
  rawToolId: string;
  status: ToolSummaryStatus;
};

export function isToolMessagePart(part: { type?: unknown }): boolean {
  return (
    typeof part.type === "string" &&
    (part.type.startsWith("tool-") || part.type === "dynamic-tool")
  );
}

export function extractRawToolId(part: {
  toolName?: unknown;
  type?: unknown;
}): string | null {
  if (typeof part.type !== "string") {
    return null;
  }
  if (part.type === "dynamic-tool") {
    return typeof part.toolName === "string" && part.toolName.trim().length > 0
      ? part.toolName.trim()
      : "dynamic-tool";
  }
  if (part.type.startsWith("tool-")) {
    return part.type.slice("tool-".length);
  }
  return null;
}

export function resolveToolDisplayInfo(rawToolId: string): {
  category: ToolDisplayCategory;
  label: string;
  pluginName?: string;
} {
  const pluginManifest = getPluginByToolId(rawToolId);
  if (pluginManifest) {
    const pluginTool = pluginManifest.tools.find(
      (item) => item.id === rawToolId
    );
    return {
      category: "plugin",
      label: `${pluginManifest.name} · ${pluginTool?.label ?? rawToolId}`,
      pluginName: pluginManifest.name,
    };
  }

  if (rawToolId.startsWith("mcp_")) {
    const hashed = mcpHashedToolLabel(rawToolId);
    if (hashed) {
      return {
        category: "mcp",
        label: `MCP : ${hashed.methodLabel.replace(/_/g, " ")}`,
      };
    }
    const rawName = rawToolId.slice("mcp_".length);
    const segments = rawName.split("_");
    const methodLabel =
      segments.length > 1
        ? `${segments[0].toUpperCase()} · ${segments.slice(1).join(" ")}`
        : rawName.replace(/_/g, " ");
    return {
      category: "mcp",
      label: `MCP : ${methodLabel}`,
    };
  }

  const agentMeta = getAgentToolMetadata(rawToolId);
  const friendly = TOOL_FRIENDLY_NAMES[rawToolId];
  if (friendly) {
    return {
      category: agentMeta || rawToolId.includes("_") ? "agent" : "native",
      label: friendly,
    };
  }

  if (agentMeta?.name) {
    return {
      category: "agent",
      label: agentMeta.name,
    };
  }

  return {
    category: "native",
    label: rawToolId === "dynamic-tool" ? "Outil" : rawToolId,
  };
}

export function buildMessageToolAnchorId(
  messageId: string,
  partIndex: number
): string {
  return `message-${messageId}-tool-${partIndex}`;
}

function hasToolOutputError(output: unknown): boolean {
  const unwrapped = unwrapAgentToolOutput(output);
  if (!unwrapped || typeof unwrapped !== "object") {
    return false;
  }
  if ("error" in unwrapped && (unwrapped as { error?: unknown }).error) {
    return true;
  }
  const structured = (unwrapped as { structuredContent?: unknown })
    .structuredContent;
  if (
    structured &&
    typeof structured === "object" &&
    "error" in structured &&
    (structured as { error?: unknown }).error
  ) {
    return true;
  }
  return false;
}

export function resolveToolSummaryStatus(
  part: Pick<
    ToolSummaryPartInput,
    "approval" | "errorText" | "output" | "state"
  >
): ToolSummaryStatus {
  if (part.state === "output-error" || part.errorText) {
    return "error";
  }
  if (
    part.state === "output-denied" ||
    (part.state === "approval-responded" && part.approval?.approved === false)
  ) {
    return "denied";
  }
  if (part.state === "approval-requested") {
    return "waiting_approval";
  }
  if (part.state === "output-available") {
    return hasToolOutputError(part.output) ? "error" : "done";
  }
  return "running";
}

function mergeGroupStatus(
  current: ToolSummaryStatus,
  incoming: ToolSummaryStatus
): ToolSummaryStatus {
  const priority: Record<ToolSummaryStatus, number> = {
    done: 0,
    denied: 1,
    waiting_approval: 2,
    running: 3,
    error: 4,
  };
  return priority[incoming] >= priority[current] ? incoming : current;
}

/**
 * Agrège les appels d'outils d'un message assistant en conservant l'ordre de
 * première apparition et les ancres DOM permettant de défiler vers chaque carte.
 */
export function summarizeMessageToolCalls(
  messageId: string,
  parts: readonly ToolSummaryPartInput[]
): SummarizedToolCall[] {
  const groups = new Map<string, SummarizedToolCall>();
  const order: string[] = [];

  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    if (!part || !isToolMessagePart(part)) {
      continue;
    }
    const rawToolId = extractRawToolId(part);
    if (!rawToolId) {
      continue;
    }

    const display = resolveToolDisplayInfo(rawToolId);
    const status = resolveToolSummaryStatus(part);
    const anchorId = buildMessageToolAnchorId(messageId, index);
    const existing = groups.get(rawToolId);

    if (existing) {
      existing.count += 1;
      existing.anchorIds.push(anchorId);
      existing.status = mergeGroupStatus(existing.status, status);
    } else {
      order.push(rawToolId);
      groups.set(rawToolId, {
        anchorIds: [anchorId],
        category: display.category,
        count: 1,
        label: display.label,
        pluginName: display.pluginName,
        rawToolId,
        status,
      });
    }
  }

  return order
    .map((id) => groups.get(id))
    .filter((entry): entry is SummarizedToolCall => Boolean(entry));
}
