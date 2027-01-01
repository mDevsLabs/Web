import type { UIMessageStreamWriter } from "ai";
import { searchArxiv } from "@/lib/ai/tools/arxiv-search";
import { askUser } from "@/lib/ai/tools/ask-user";
import { audioGenerate } from "@/lib/ai/tools/audio-generate";
import { audioPodcast } from "@/lib/ai/tools/audio-podcast";
import { calculator } from "@/lib/ai/tools/calculator";
import { createCalendarReminderTool } from "@/lib/ai/tools/calendar-reminder";
import { codeExecution } from "@/lib/ai/tools/code-execution";
import { createDocument } from "@/lib/ai/tools/create-document";
import { cryptoTools } from "@/lib/ai/tools/crypto-tools";
import { currencyConverter } from "@/lib/ai/tools/currency-converter";
import { dataTableAnalyzer } from "@/lib/ai/tools/data-table-analyzer";
import { dateTime } from "@/lib/ai/tools/datetime";
import { designColorTools } from "@/lib/ai/tools/design-color-tools";
import { devToolbox } from "@/lib/ai/tools/dev-toolbox";
import { documentParser } from "@/lib/ai/tools/document-parser";
import { editDocument } from "@/lib/ai/tools/edit-document";
import { financeCalculator } from "@/lib/ai/tools/finance-calculator";
import { generateChart } from "@/lib/ai/tools/generate-chart";
import { generateDiagram } from "@/lib/ai/tools/generate-diagram";
import { getAccountProfileTool } from "@/lib/ai/tools/get-account-profile";
import { getAccountUsage } from "@/lib/ai/tools/get-account-usage";
import { getConversationsByDateTool } from "@/lib/ai/tools/get-conversations-by-date";
import { getUsageStatsTool } from "@/lib/ai/tools/get-usage-stats";
import { searchGithub } from "@/lib/ai/tools/github-search";
import { httpNetworkToolbox } from "@/lib/ai/tools/http-network-toolbox";
import { imageGenerate } from "@/lib/ai/tools/image-generate";
import { maiMusicTool } from "@/lib/ai/tools/mai-music";
import { markdownToolbox } from "@/lib/ai/tools/markdown-toolbox";
import { memory } from "@/lib/ai/tools/memory";
import { note } from "@/lib/ai/tools/note";
import { qrCodeGenerator } from "@/lib/ai/tools/qr-code-generator";
import { createQuizzlyChatTools } from "@/lib/ai/tools/quizzly";
import { readUrl } from "@/lib/ai/tools/read-url";
import { requestSuggestions } from "@/lib/ai/tools/request-suggestions";
import { schemaFormatToolbox } from "@/lib/ai/tools/schema-format-toolbox";
import { unitFormatConverter } from "@/lib/ai/tools/unit-format-converter";
import { updateAccountProfile } from "@/lib/ai/tools/update-account-profile";
import { updateDocument } from "@/lib/ai/tools/update-document";
import { updateProfilePicture } from "@/lib/ai/tools/update-profile-picture";
import { createVibeChatTools } from "@/lib/ai/tools/vibe";
import { webCapture } from "@/lib/ai/tools/web-capture";
import { webSearch } from "@/lib/ai/tools/web-search";
import { createWorkspaceChatTools } from "@/lib/ai/tools/workspace";
import type { MaiUser } from "@/lib/auth/session";
import { guardNativeChatTools } from "@/lib/chat/native-tool-guard";
import {
  type ChatToolEligibility,
  isChatToolEligible,
} from "@/lib/chat/tool-policy";
import { logChatToolExecution } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";

export type ChatToolDeps = {
  dataStream: UIMessageStreamWriter<ChatMessage>;
  /**
   * Conversation porteuse de la requête. `null` pour une conversation pas encore
   * persistée : les exécutions d'outils sont alors journalisées sans lien, ce
   * qui les rend comptables pour le compte mais non rattachables à une
   * conversation. Rien n'est perdu, et `ToolExecution.chatId` n'est pas une clé
   * étrangère — donc aucune écriture ne peut échouer sur une ligne `Chat`
   * absente.
   */
  chatId: string | null;
  sessionToken: string;
  userId: string;
  userEmail: string;
  isGhostMode: boolean;
  chatModel: string;
  maiUser: MaiUser;
  memoryActive: boolean;
  memoryAllowAdd: boolean;
  memoryLimit: number;
  effectiveAgentId: string | null;
  /**
   * Capacités du modèle (`capabilities.tools` du catalogue). Faux : l'objet
   * renvoyé est vide, plugins et MCP compris. Absent : traité comme vrai, pour
   * les appelants qui filtrent déjà leur plateau.
   */
  toolsSupported?: boolean;
  /** Fuseau IANA fiable de l'utilisateur (repli Europe/Paris). */
  userTimezone?: string | null;
};

/**
 * Enveloppe les outils de PLUGIN du canal Chat pour journaliser chaque exécution
 * dans `ToolExecution` (migration 0036).
 *
 * Pourquoi seulement les plugins : le MCP du Chat est DÉJÀ journalisé, dans
 * `McpLog`, par `createMcpChatTools` (lib/mcp/chat-tools.ts) — durée, entrée,
 * sortie, statut d'approbation. Écrire aussi ces appels dans `ToolExecution`
 * ferait compter chaque appel MCP deux fois dans le classement « Outils les
 * plus utilisés », qui lit les deux tables. Les plugins, eux, n'étaient tracés
 * nulle part : c'est le trou que cette fonction comble.
 *
 * Le journal est best-effort : une écriture ratée est avalée, jamais relancée
 * dans le chemin de l'appel. Le résultat de l'outil est RENDU TEL QUEL, valeur
 * d'origine et non une enveloppe — le modèle ne doit pas voir de différence, et
 * un plugin qui renvoie `{ error }` doit continuer de renvoyer `{ error }`.
 *
 * Un outil sans `execute` est renvoyé tel quel : il peut s'agir d'un outil
 * d'approbation, qui n'exécute rien tant que l'utilisateur n'a pas validé, et
 * l'envelopper créerait un faux comptage.
 */
function tracePluginTools(
  tools: Record<string, any>,
  context: { chatId: string | null; userId: string }
): Record<string, any> {
  const traced: Record<string, any> = {};
  for (const [toolId, tool] of Object.entries(tools)) {
    const execute = tool?.execute;
    if (typeof execute !== "function") {
      traced[toolId] = tool;
      continue;
    }
    traced[toolId] = {
      ...tool,
      execute: async (args: unknown, options: unknown) => {
        const startedAt = Date.now();
        try {
          const output = await execute(args, options);
          // `.catch` et non `await` : le journal ne doit pas retarder la
          // réponse ni, en cas de panne de la base, faire échouer l'appel dont
          // la valeur est déjà prête.
          void logChatToolExecution({
            category: "plugins",
            chatId: context.chatId,
            durationMs: Date.now() - startedAt,
            input: args,
            output,
            status: "completed",
            toolId,
            userId: context.userId,
          }).catch(() => {});
          return output;
        } catch (error) {
          void logChatToolExecution({
            category: "plugins",
            chatId: context.chatId,
            durationMs: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
            input: args,
            status: "failed",
            toolId,
            userId: context.userId,
          }).catch(() => {});
          throw error;
        }
      },
    };
  }
  return traced;
}

export function createChatTools(
  deps: ChatToolDeps,
  mcpTools: Record<string, any> = {},
  pluginTools: Record<string, any> = {}
) {
  const {
    chatId,
    dataStream,
    sessionToken,
    userId,
    userEmail,
    isGhostMode,
    chatModel,
    maiUser,
    memoryActive,
    memoryAllowAdd,
    memoryLimit,
    effectiveAgentId,
  } = deps;

  const eligibility: ChatToolEligibility = {
    hasSessionToken: sessionToken.trim().length > 0,
    isGhostMode,
    memoryActive,
    toolsSupported: deps.toolsSupported !== false,
  };

  const userSession = {
    user: isGhostMode ? null : { email: userEmail, id: userId },
  } as any;

  const userSessionWithToken = {
    token: sessionToken,
    user: isGhostMode
      ? null
      : { email: userEmail, id: userId, token: sessionToken },
  } as any;

  // Ordre de fusion : les outils de plugins et de serveurs MCP sont injectés EN
  // PREMIER, les outils natifs ensuite. Un outil natif ne peut donc jamais être
  // masqué par un plugin (la validation interdit déjà toute collision
  // d'identifiant ; cet ordre rend l'invariant explicite et testable).
  // Le filtre final est la politique partagée avec le prompt : un outil
  // inéligible n'existe pas dans l'objet, même s'il a été construit plus haut.
  const assembled = {
    ...tracePluginTools(pluginTools, { chatId, userId }),
    ...mcpTools,
    ...guardNativeChatTools({
      askUser,
      audioGenerate: audioGenerate({
        dataStream,
        session: userSessionWithToken,
      }),
      audioPodcast: audioPodcast({
        dataStream,
        session: userSessionWithToken,
      }),
      calculator,
      calendarReminder: createCalendarReminderTool({
        userTimezone: deps.userTimezone,
      }),
      codeExecution,
      createDocument: createDocument({
        dataStream,
        modelId: chatModel,
        session: userSession,
      }),
      cryptoTools,
      currencyConverter,
      dataTableAnalyzer,
      dateTime,
      designColorTools,
      devToolbox,
      documentParser,
      editDocument: editDocument({
        dataStream,
        session: userSession,
      }),
      financeCalculator,
      generateChart,
      generateDiagram,
      httpNetworkToolbox,
      markdownToolbox,
      schemaFormatToolbox,
      getAccountProfile: getAccountProfileTool({ maiUser }),
      getAccountUsage: getAccountUsage({ maiUser, sessionToken }),
      getConversationsByDate: getConversationsByDateTool({
        userId: isGhostMode ? null : userId,
      }),
      getUsageStats: getUsageStatsTool({
        userEmail,
        userId: isGhostMode ? null : userId,
      }),
      ...(isGhostMode
        ? {}
        : createQuizzlyChatTools({
            avatarUrl: maiUser.avatarUrl,
            userId,
            username: maiUser.username,
          })),
      ...(isGhostMode
        ? {}
        : createVibeChatTools({
            email: userEmail,
            userId,
            username: maiUser.username,
          })),
      ...(isGhostMode ? {} : createWorkspaceChatTools({ userId })),
      ...(isGhostMode ? {} : { maiMusic: maiMusicTool({ userId }) }),
      unitFormatConverter,
      imageGenerate: imageGenerate({
        dataStream,
        session: userSessionWithToken,
      }),
      updateAccountProfile: updateAccountProfile({ maiUser }),
      updateProfilePicture: updateProfilePicture(),
      ...(memoryActive
        ? {
            memory: memory({
              agentId: effectiveAgentId,
              allowAdd: memoryAllowAdd,
              memoryLimit,
              userId,
            }),
          }
        : {}),
      note: note({
        dataStream,
        session: userSession,
      }),
      qrCodeGenerator,
      readUrl,
      searchArxiv,
      searchGithub,
      requestSuggestions: requestSuggestions({
        dataStream,
        modelId: chatModel,
        session: userSession,
      }),
      updateDocument: updateDocument({
        dataStream,
        modelId: chatModel,
        session: userSession,
      }),
      webCapture,
      webSearch,
    }),
  };

  return Object.fromEntries(
    Object.entries(assembled).filter(([toolId]) =>
      isChatToolEligible(toolId, eligibility)
    )
  );
}
