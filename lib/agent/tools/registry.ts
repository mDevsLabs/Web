import "server-only";

import { AGENT_TOOL_CATALOG } from "@/lib/agent/tools/catalog";
import { toRegisteredTool } from "@/lib/agent/tools/define-tool";
import {
  getAccountUsageAgentTool,
  getUsageStatsAgentTool,
} from "@/lib/agent/tools/internal/account-stats";
import { askUserTool } from "@/lib/agent/tools/internal/ask-user";
import { attachToProjectTool } from "@/lib/agent/tools/internal/attach-to-project";
import { calculatorTool } from "@/lib/agent/tools/internal/calculator";
import { codeExecutionTool } from "@/lib/agent/tools/internal/code-execution";
import {
  computerBrowserClickTool,
  computerBrowserDownloadTool,
  computerBrowserOpenTool,
  computerBrowserSubmitTool,
  computerBrowserTypeTool,
  computerEraseWorkspaceTool,
  computerFileDeleteTool,
  computerFileListTool,
  computerFileReadTool,
  computerFileSendToThreadTool,
  computerFileWriteTool,
  computerTerminalExecTool,
} from "@/lib/agent/tools/internal/computer";
import { convertUnitsTool } from "@/lib/agent/tools/internal/convert-units";
import { createArtifactTool } from "@/lib/agent/tools/internal/create-artifact";
import { dateTimeTool } from "@/lib/agent/tools/internal/date-time";
import { exportDeliverableTool } from "@/lib/agent/tools/internal/export-deliverable";
import { fetchRssTool } from "@/lib/agent/tools/internal/fetch-rss";
import { generateAudioTool } from "@/lib/agent/tools/internal/generate-audio";
import { generateImageTool } from "@/lib/agent/tools/internal/generate-image";
import {
  devToolboxAgentTool,
  maiMusicAgentTool,
  unitFormatConverterAgentTool,
} from "@/lib/agent/tools/internal/mai-music-and-dev";
import { manageMemoryTool } from "@/lib/agent/tools/internal/manage-memory";
import {
  dataTableAnalyzerAgentTool,
  designColorToolsAgentTool,
  financeCalculatorAgentTool,
  httpNetworkToolboxAgentTool,
  markdownToolboxAgentTool,
  schemaFormatToolboxAgentTool,
} from "@/lib/agent/tools/internal/productivity-and-tech-tools";
import {
  quizzlyCreateQuizAgentTool,
  quizzlyProfileAgentTool,
  quizzlyQuestsAgentTool,
  quizzlyStatsAgentTool,
} from "@/lib/agent/tools/internal/quizzly";
import { readFileTool } from "@/lib/agent/tools/internal/read-file";
import { readUrlTool } from "@/lib/agent/tools/internal/read-url";
import { searchWebTool } from "@/lib/agent/tools/internal/search-web";
import { searchWorkspaceTool } from "@/lib/agent/tools/internal/search-workspace";
import { suggestFollowupsTool } from "@/lib/agent/tools/internal/suggest-followups";
import { tasksTool } from "@/lib/agent/tools/internal/tasks";
import { textStatsTool } from "@/lib/agent/tools/internal/text-stats";
import {
  vibeAnalyticsAgentTool,
  vibeCreatePostAgentTool,
  vibeInteractAgentTool,
  vibeSearchAgentTool,
  vibeSendMessageAgentTool,
  vibeStatsAgentTool,
} from "@/lib/agent/tools/internal/vibe";
import {
  listAgentsAgentTool,
  listNotificationsAgentTool,
  listPlanningAgentTool,
  listSearchAlertsAgentTool,
  listSkillsAgentTool,
  managePlanningAgentTool,
  manageSearchAlertsAgentTool,
} from "@/lib/agent/tools/internal/workspace-extras";
import type { AgentTool, RegisteredAgentTool } from "@/lib/agent/types";

// Registre centralisé des outils Agent. Ajouter une capacité se limite à
// définir l'outil (defineTool) puis à l'enregistrer ici : le runtime, le
// sélecteur, la couche d'adaptation et l'interface d'activité le prennent en
// charge automatiquement.

const registry = new Map<string, RegisteredAgentTool>();
let builtinsRegistered = false;

export function registerAgentTool<Input>(tool: AgentTool<Input>): void {
  const registered = toRegisteredTool(tool);
  registry.set(registered.id, registered);
}

export function registerBuiltinAgentTools(): void {
  if (builtinsRegistered) {
    return;
  }
  builtinsRegistered = true;

  registerAgentTool(askUserTool);
  registerAgentTool(searchWebTool);
  registerAgentTool(readUrlTool);
  registerAgentTool(readFileTool);
  registerAgentTool(createArtifactTool);
  registerAgentTool(exportDeliverableTool);
  registerAgentTool(attachToProjectTool);
  registerAgentTool(codeExecutionTool);
  registerAgentTool(computerBrowserOpenTool);
  registerAgentTool(computerBrowserClickTool);
  registerAgentTool(computerBrowserTypeTool);
  registerAgentTool(computerBrowserSubmitTool);
  registerAgentTool(computerBrowserDownloadTool);
  registerAgentTool(computerTerminalExecTool);
  registerAgentTool(computerFileListTool);
  registerAgentTool(computerFileReadTool);
  registerAgentTool(computerFileWriteTool);
  registerAgentTool(computerFileDeleteTool);
  registerAgentTool(computerFileSendToThreadTool);
  registerAgentTool(computerEraseWorkspaceTool);
  registerAgentTool(tasksTool);
  registerAgentTool(calculatorTool);
  registerAgentTool(dateTimeTool);
  registerAgentTool(convertUnitsTool);
  registerAgentTool(textStatsTool);
  registerAgentTool(fetchRssTool);
  registerAgentTool(searchWorkspaceTool);
  registerAgentTool(suggestFollowupsTool);
  registerAgentTool(generateImageTool);
  registerAgentTool(generateAudioTool);
  registerAgentTool(manageMemoryTool);
  registerAgentTool(getAccountUsageAgentTool);
  registerAgentTool(getUsageStatsAgentTool);
  registerAgentTool(quizzlyProfileAgentTool);
  registerAgentTool(quizzlyStatsAgentTool);
  registerAgentTool(quizzlyQuestsAgentTool);
  registerAgentTool(quizzlyCreateQuizAgentTool);
  registerAgentTool(vibeStatsAgentTool);
  registerAgentTool(vibeAnalyticsAgentTool);
  registerAgentTool(vibeSearchAgentTool);
  registerAgentTool(vibeCreatePostAgentTool);
  registerAgentTool(vibeSendMessageAgentTool);
  registerAgentTool(vibeInteractAgentTool);
  registerAgentTool(listNotificationsAgentTool);
  registerAgentTool(listAgentsAgentTool);
  registerAgentTool(listSkillsAgentTool);
  registerAgentTool(listPlanningAgentTool);
  registerAgentTool(managePlanningAgentTool);
  registerAgentTool(listSearchAlertsAgentTool);
  registerAgentTool(manageSearchAlertsAgentTool);
  registerAgentTool(maiMusicAgentTool);
  registerAgentTool(unitFormatConverterAgentTool);
  registerAgentTool(devToolboxAgentTool);
  registerAgentTool(dataTableAnalyzerAgentTool);
  registerAgentTool(markdownToolboxAgentTool);
  registerAgentTool(httpNetworkToolboxAgentTool);
  registerAgentTool(schemaFormatToolboxAgentTool);
  registerAgentTool(designColorToolsAgentTool);
  registerAgentTool(financeCalculatorAgentTool);
}

export function getRegisteredAgentTool(
  toolId: string
): RegisteredAgentTool | null {
  registerBuiltinAgentTools();
  return registry.get(toolId) ?? null;
}

export function listRegisteredAgentTools(): RegisteredAgentTool[] {
  registerBuiltinAgentTools();
  return [...registry.values()];
}

export function listRegisteredAgentToolIds(): string[] {
  return listRegisteredAgentTools().map((tool) => tool.id);
}

export function getRegisteredAgentTools(
  toolIds: string[]
): RegisteredAgentTool[] {
  return toolIds
    .map((toolId) => getRegisteredAgentTool(toolId))
    .filter((tool): tool is RegisteredAgentTool => tool !== null);
}

// Vérification de cohérence : chaque entrée du catalogue (métadonnées, source
// unique de l'interface) doit avoir une exécution enregistrée. Utilisée par les
// tests et en développement pour éviter toute dérive entre les deux.
export function findCatalogEntriesWithoutImplementation(): string[] {
  const registeredIds = new Set(listRegisteredAgentToolIds());
  return Object.keys(AGENT_TOOL_CATALOG).filter((id) => !registeredIds.has(id));
}
