import "server-only";

import { generateText } from "ai";
import { readReasoningTokens, resolveBillableTotal } from "@/lib/agent/usage";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { fetchModelsForUser } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { calculator } from "@/lib/ai/tools/calculator";
import { codeExecution } from "@/lib/ai/tools/code-execution";
import { dateTime } from "@/lib/ai/tools/datetime";
import { mergeToolHints } from "@/lib/ai/tools/hints";
import { readUrl } from "@/lib/ai/tools/read-url";
import { webSearch } from "@/lib/ai/tools/web-search";
import type { CanonicalTier } from "@/lib/auth/plan";
import { loadMcpContext } from "@/lib/chat/mcp";
import { buildMemoryContext, joinMemoryBlocks } from "@/lib/chat/memory";
import { guardNativeChatTools } from "@/lib/chat/native-tool-guard";
import { planifierReveil } from "@/lib/cron/schedule";
import { observeWakeScheduleResult } from "@/lib/cron/wake-observer";
import { getUserApiKey } from "@/lib/db/api-keys";
import {
  claimScheduledMessage,
  createNotification,
  getAgentById,
  getChatById,
  getChatSecurity,
  getMessagesByChatId,
  getPluginInstallationsByUserId,
  getSkillById,
  getWeeklyAiTokenUsage,
  recordTokenUsage,
  releaseScheduledMessageClaim,
  rescheduleRecurringMessage,
  saveChat,
  saveMessages,
  setScheduledMessageStatus,
} from "@/lib/db/queries";
import { getUserPreferences } from "@/lib/db/queries/users";
import { getPersistedTier } from "@/lib/db/users";
import { createIntegrationSecretResolver } from "@/lib/integrations/tokens";
import { requireOwnedPlanningChat } from "@/lib/planning/chat-access";
import { runDailyBriefingForUser } from "@/lib/planning/daily-briefing";
import { isDailyBriefingSchedule } from "@/lib/planning/daily-briefing-pure";
import {
  announcePlanningTools,
  createPlanningLoopControls,
  mergePlanningTools,
  planningAssistantParts,
  planningExecutionOutcome,
  planningModelToolParams,
  planningToolsSupported,
  resolvePlanningModel,
  toPlanningModelMessages,
} from "@/lib/planning/generation";
import {
  buildScheduleFromRecord,
  computeNextOccurrence,
  type PlanningRecurrence,
  type RecurrenceSchedule,
} from "@/lib/planning/recurrence";
import { deriveScheduleToolMode } from "@/lib/planning/tool-mode";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { getPluginManifest } from "@/lib/plugins/core/catalog";
import {
  createPluginTools,
  getPluginSystemHints,
} from "@/lib/plugins/core/server";
import { customPluginChatTools } from "@/lib/plugins/core/user-plugin-tools";
import { buildChatSystemPrompt } from "@/lib/prompts/chat";
import {
  composePersonalInstructions,
  type PersonalBlock,
} from "@/lib/prompts/personal";
import { generateUUID } from "@/lib/utils";

export type { PlanningRecurrence };

/**
 * Contrôle du forfait et du quota hebdomadaire en mode fail-closed.
 *
 * Si le forfait ou la consommation hebdomadaire est illisible en base,
 * l'exécution est différée exactement comme lorsque le quota est épuisé :
 * aucune exécution gratuite n'est autorisée sur une lecture défaillante.
 */
async function checkPlanningWeeklyQuota(
  userId: string
): Promise<
  | { allowed: true; tier: CanonicalTier }
  | { allowed: false; reason: "quota_exhausted" | "quota_unavailable" }
> {
  const persisted = await getPersistedTier({ userId });
  if (!persisted.ok) {
    return { allowed: false, reason: "quota_unavailable" };
  }
  const used = await getWeeklyAiTokenUsage({ userId });
  if (used === null) {
    return { allowed: false, reason: "quota_unavailable" };
  }
  const limit = getTierChatWeeklyLimit(persisted.tier);
  if (limit > 0 && used >= limit) {
    return { allowed: false, reason: "quota_exhausted" };
  }
  return { allowed: true, tier: persisted.tier };
}

const PLANNING_TICK_CONCURRENCY = 3;
const PLANNING_TICK_BUDGET_MS = 285_000;
const PLANNING_TICK_DEADLINE_BUFFER_MS = 10_000;

function isAbortDeadlineError(
  error: unknown,
  abortSignal?: AbortSignal
): boolean {
  if (abortSignal?.aborted) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

export async function executeScheduledMessage(
  scheduledId: string,
  options?: { abortSignal?: AbortSignal }
) {
  const abortSignal = options?.abortSignal;
  // La réservation atomique empêche deux workers d'exécuter la même
  // planification. Les exécutions explicites d'un item failed restent possibles.
  const item = await claimScheduledMessage({ id: scheduledId });
  if (!item) {
    return { skipped: true, status: "not_claimable" };
  }
  if (abortSignal?.aborted) {
    await releaseScheduledMessageClaim({ id: item.id }).catch(() => {});
    return {
      deferred: true,
      reason: "deadline",
      status: "deferred",
      success: false,
    };
  }

  // Quota épuisé ou base de quotas illisible : on DIFFÈRE en fail-closed.
  const quotaCheck = await checkPlanningWeeklyQuota(item.userId);
  if (!quotaCheck.allowed) {
    await releaseScheduledMessageClaim({ id: item.id });
    console.warn(
      JSON.stringify({
        event:
          quotaCheck.reason === "quota_exhausted"
            ? "planning_quota_exhausted"
            : "planning_quota_unavailable",
        userId: item.userId,
      })
    );
    return { deferred: true, status: quotaCheck.reason };
  }
  const userTier = quotaCheck.tier;

  try {
    const userId = item.userId;
    let targetChatId = item.chatId;
    // Mode de la conversation cible, figé pour l'attribution de la consommation
    // (migration 0035). Une planification peut écrire dans une conversation
    // EXISTANTE, dont le mode n'est pas forcément « chat»: le lire vaut mieux
    // que supposer, d'autant que la conversation peut être supprimée ensuite.
    let targetMode: "chat" | "agent" = "chat";
    let targetProjectId: string | null = null;
    let existingChat: Awaited<ReturnType<typeof getChatById>> = null;

    if (targetChatId) {
      const access = await requireOwnedPlanningChat({
        chatId: targetChatId,
        user: {
          email: null,
          id: userId,
          username: null,
        },
      });
      if (access.response) {
        throw new Error(
          "La conversation cible n'appartient pas à l'utilisateur."
        );
      }
      existingChat = await getChatById({ id: targetChatId });
      targetMode = existingChat?.mode === "agent" ? "agent" : "chat";
      targetProjectId = existingChat?.projectId ?? null;

      // Un tick d'arrière-plan n'a pas de cookie de déverrouillage : une
      // conversation sécurisée ne peut pas être alimentée par la
      // planification. On clôt l'item avec un motif lisible plutôt que de le
      // reprendre à chaque tick.
      if (existingChat) {
        const security = await getChatSecurity({
          chatId: existingChat.id,
        });
        if (security) {
          await setScheduledMessageStatus({
            id: item.id,
            lastError:
              "Conversation sécurisée : déverrouillez-la ou retirez son PIN pour reprendre la planification.",
            status: "failed",
          });
          console.warn(
            JSON.stringify({
              chatId: existingChat.id,
              event: "planning_secured_chat_skipped",
            })
          );
          return { skipped: true, status: "secured_chat" };
        }
      }
    }

    // Preset « Briefing quotidien » (Lot E) : compose une Page dédiée par jour
    // au lieu d'ouvrir une conversation de chat.
    if (isDailyBriefingSchedule(item)) {
      const briefing = await runDailyBriefingForUser({
        tier: userTier,
        timezone: item.timezone,
        userId,
      });
      if (!briefing.ok) {
        await setScheduledMessageStatus({
          id: item.id,
          lastError: briefing.message,
          status: "failed",
        });
        return { error: briefing.message, status: "failed", success: false };
      }
      await setScheduledMessageStatus({
        executedAt: new Date(),
        id: item.id,
        lastError: null,
        status: "completed",
      });
      const recurrence = (item.recurrence as PlanningRecurrence) || "none";
      if (recurrence !== "none") {
        const reference = new Date();
        const schedule: RecurrenceSchedule = buildScheduleFromRecord(item, {
          scheduledAt: reference,
        });
        const nextDate = computeNextOccurrence(schedule, reference);
        if (nextDate) {
          await rescheduleRecurringMessage({
            id: item.id,
            nextScheduledAt: nextDate,
          });
          const wakeResult = await planifierReveil({
            deduplicationId: `planning-${item.id}-${nextDate.getTime()}`,
            echeance: nextDate,
            payload: { scheduledMessageId: item.id },
            route: "/api/cron/planning",
          });
          observeWakeScheduleResult(wakeResult, {
            entityId: item.id,
            kind: "planning",
            route: "/api/cron/planning",
          });
        }
      }
      return {
        chatId: briefing.pageId,
        status: "completed",
        success: true,
      };
    }

    // Déterminer ou créer la discussion cible
    if (item.createMode === "new_chat" || !targetChatId) {
      targetChatId = generateUUID();
      await saveChat({
        agentId: item.agentId ?? null,
        customInstructions: item.customInstructions ?? null,
        id: targetChatId,
        projectId: null,
        skillId: null,
        tags: ["planifié"],
        temperatureOverride: item.temperature ?? null,
        title: item.title || "Message planifié",
        userId,
        visibility: "private",
      });
    } else if (!existingChat) {
      // La conversation annoncée par la planification a disparu entre-temps
      // (suppression manuelle): on repart sur une conversation neuve plutôt
      // que d'échouer, et l'attribution repart sur le mode par défaut.
      targetChatId = generateUUID();
      targetMode = "chat";
      targetProjectId = null;
      await saveChat({
        agentId: item.agentId ?? null,
        customInstructions: item.customInstructions ?? null,
        id: targetChatId,
        projectId: null,
        skillId: null,
        tags: ["planifié"],
        temperatureOverride: item.temperature ?? null,
        title: item.title || "Message planifié",
        userId,
        visibility: "private",
      });
    }

    // Charger les messages précédents de la discussion
    const existingDbMsgs = await getMessagesByChatId({ id: targetChatId });
    const userMessageId = generateUUID();
    const assistantMessageId = generateUUID();

    // Fichiers cloud / bibliothèque attachés
    const planningCloudUrls: string[] = Array.isArray(item.cloudFileUrls)
      ? (item.cloudFileUrls as string[])
      : [];

    const userAttachments = planningCloudUrls.map((url) => {
      const fileName = decodeURIComponent(url.split("/").pop() || "fichier");
      return {
        contentType: "application/octet-stream",
        name: fileName,
        url,
      };
    });

    // Enregistrer le message de l'utilisateur avec ses pièces jointes
    await saveMessages({
      messages: [
        {
          attachments: userAttachments,
          chatId: targetChatId,
          createdAt: new Date(),
          id: userMessageId,
          parts: [{ text: item.prompt, type: "text" }],
          role: "user",
        },
      ],
    });

    // Récupérer la clé API si disponible, le catalogue, les préférences et la mémoire.
    const [userApiKey, userPrefs, memoryContext] = await Promise.all([
      getUserApiKey(userId),
      getUserPreferences(userId).catch(() => null),
      buildMemoryContext({
        effectiveAgentId: item.agentId ?? null,
        effectiveProjectId: targetProjectId ?? null,
        isGhostMode: false,
        tier: userTier,
        userId,
      }),
    ]);
    const memoryBlock = joinMemoryBlocks(memoryContext);
    const catalogModelsPromise = fetchModelsForUser({
      apiKey: userApiKey,
      userId,
    });

    // Instructions de l'agent
    let agentInstructions: string | null = null;
    let agentModel: string | null = null;
    let agentTemp: number | null = null;
    let agentCloudUrls: string[] = [];
    let agentSkillInstructions: string[] = [];
    let agentSkillToolIds: string[] = [];
    let agentMcpServerIds: string[] = [];
    let agentSkillMcpServerIds: string[] = [];
    const agentSkillMcpToolFilter: Record<string, string[] | null> = {};
    if (item.agentId) {
      const ag = await getAgentById({ id: item.agentId, userId });
      if (ag) {
        agentInstructions = ag.instructions || null;
        agentModel = ag.defaultModelId || null;
        agentTemp = ag.temperature ?? null;
        agentCloudUrls = Array.isArray(ag.cloudFileUrls)
          ? (ag.cloudFileUrls as string[])
          : [];
        const skillIds = Array.isArray(ag.skillIds)
          ? (ag.skillIds as string[]).filter(
              (skillId): skillId is string => typeof skillId === "string"
            )
          : [];
        const skills = await Promise.all(
          skillIds.map((skillId) =>
            getSkillById({ id: skillId, userId }).catch(() => null)
          )
        );
        agentSkillInstructions = skills
          .map((skill) => skill?.instructions?.trim())
          .filter((instructions): instructions is string =>
            Boolean(instructions)
          );
        agentSkillToolIds = Array.from(
          new Set(
            skills.flatMap((skill) =>
              Array.isArray(skill?.tools) ? (skill.tools as string[]) : []
            )
          )
        );
        agentMcpServerIds = Array.isArray(ag.mcpServerIds)
          ? (ag.mcpServerIds as string[])
          : [];
        agentSkillMcpServerIds = Array.from(
          new Set(
            skills.flatMap((skill) =>
              Array.isArray(skill?.mcpServerIds)
                ? (skill.mcpServerIds as string[])
                : []
            )
          )
        );
        for (const skill of skills) {
          if (skill?.mcpToolFilter && typeof skill.mcpToolFilter === "object") {
            Object.assign(
              agentSkillMcpToolFilter,
              skill.mcpToolFilter as Record<string, string[] | null>
            );
          }
        }
      }
    }

    const requestedModel = item.modelId || agentModel || DEFAULT_CHAT_MODEL;
    const effectiveTemp = item.temperature ?? agentTemp ?? undefined;

    const catalogModels = await catalogModelsPromise;
    const modelResolution = resolvePlanningModel({
      catalogModels,
      requestedModel,
      tier: userTier,
    });
    const effectiveModel = modelResolution.effectiveModel;

    if (modelResolution.fallbackFromModel) {
      console.warn(
        JSON.stringify({
          event: "planning_model_fallback",
          fromModel: modelResolution.fallbackFromModel,
          scheduledMessageId: item.id,
          tier: userTier,
          toModel: effectiveModel,
          userId,
        })
      );
      await createNotification({
        body: `Le modèle « ${modelResolution.fallbackFromModel} » n'est plus autorisé ou disponible pour votre forfait (${userTier}). La tâche « ${item.title} » a été exécutée avec « ${effectiveModel} ».`,
        link: `/chat/${targetChatId}`,
        title: "Modèle de planification remplacé",
        type: "ai_response",
        userId,
      }).catch(() => {});
    }

    // Bloc personnalisé: même contrat que le Chat et l'Agent — le socle vient
    // de lib/prompts/chat.ts, ces consignes arrivent en dernier, délimitées.
    const allAttachedUrls = Array.from(
      new Set([...planningCloudUrls, ...agentCloudUrls])
    );
    const personalBlocks: PersonalBlock[] = [
      { body: agentInstructions, label: "ASSISTANT ACTIF" },
      {
        body: agentSkillInstructions.join("\n\n") || null,
        label: "COMPÉTENCES DE L'ASSISTANT",
      },
      {
        body:
          userPrefs?.enabled && userPrefs.customInstructions?.trim()
            ? userPrefs.customInstructions.trim()
            : null,
        label: "INSTRUCTIONS DU COMPTE",
      },
      { body: memoryBlock, label: "MÉMOIRE" },
      { body: item.customInstructions, label: "INSTRUCTIONS PARTICULIÈRES" },
      {
        body:
          allAttachedUrls.length > 0
            ? [
                "FICHIERS JOINTS DE LA BIBLIOTHÈQUE / CLOUD:",
                ...allAttachedUrls.map(
                  (url) =>
                    `- ${decodeURIComponent(url.split("/").pop() || "fichier")} (${url})`
                ),
              ].join("\n")
            : null,
        label: "RESSOURCES JOINTES",
      },
      {
        body: `Ce message a été envoyé automatiquement à la date et heure planifiée (${new Date().toLocaleString("fr-FR")}). Réponds de manière complète et structurée.`,
        label: "DÉCLENCHEMENT",
      },
    ];
    const personalBlock = composePersonalInstructions(personalBlocks);

    const modelInstance = getLanguageModel(effectiveModel, {
      apiKey: userApiKey,
      fournisseur: modelResolution.entry?.fournisseur ?? null,
      userId,
    });

    // Périmètre d'outils de l'exécution: 3 modes (cf. lib/planning/tool-mode).
    // L'ancien champ "enabledTools" (liste d'outils unitaires) n'est plus lu:
    // l'exécuteur ne connaît que 4 outils natifs, plus les plugins, les
    // serveurs MCP et les tools de skills — cocher un outil natif non pris en
    // charge n'avait aucun effet. On dérive un mode des données existantes
    // pour les tâches créées avant la migration 0029.
    const toolMode = deriveScheduleToolMode({
      enabledTools: item.enabledTools,
      storedMode: item.toolMode,
    });
    const wantsNativeTools = toolMode === "auto";
    // « Automatique» et « Plugins / MCP et Skills» chargent tous deux le
    // contexte MCP (serveurs de l'agent ou, à défaut, serveurs par défaut de
    // l'utilisateur — c'est ce que faisait l'ancien enabledTools "mcp").
    // Seul « Aucun» s'en passe.
    const wantsMcp = toolMode !== "none";

    // Outils de plugins autorisés: mêmes règles que dans le chat, seuls les
    // plugins installés et activés par l'utilisateur sont disponibles.
    const pluginInstallations = await getPluginInstallationsByUserId({
      userId,
    });
    const enabledPluginIds =
      toolMode === "none"
        ? []
        : pluginInstallations.flatMap((installation) => {
            if (!installation.isEnabled) return [];
            const plugin = getPluginManifest(installation.pluginId);
            return plugin ? [plugin.id] : [];
          });
    // La planification n'est pas un canal interactif: `createPluginTools` n'y
    // sert que la lecture des connecteurs. Une écriture planifiée relève de
    // l'Agent, seule voie où le moteur de permissions peut la soumettre à
    // approbation.
    const pluginTools = createPluginTools(
      {
        channel: "planning",
        chatModel: effectiveModel,
        isGhostMode: false,
        secretResolver: createIntegrationSecretResolver({ userId }),
        userId,
      },
      enabledPluginIds
    );
    const customPlugins =
      toolMode === "none"
        ? { addendum: "", ids: [] as string[], tools: {} }
        : await customPluginChatTools(userId);
    const effectiveMcpServerIds =
      agentSkillMcpServerIds.length > 0
        ? agentSkillMcpServerIds
        : agentMcpServerIds;
    const mcpContext = wantsMcp
      ? await loadMcpContext({
          chatId: targetChatId,
          isToolApprovalFlow: false,
          messages: null,
          requestedTools: ["mcp"],
          serverIds:
            effectiveMcpServerIds.length > 0
              ? effectiveMcpServerIds
              : undefined,
          skillMcpServerIds: agentSkillMcpServerIds,
          skillMcpToolFilter:
            Object.keys(agentSkillMcpToolFilter).length > 0
              ? agentSkillMcpToolFilter
              : null,
          userId,
        }).catch(() => null)
      : null;
    const executableMcpTools = Object.fromEntries(
      Object.entries(mcpContext?.mcpTools ?? {}).filter(
        ([, tool]) =>
          typeof (tool as { execute?: unknown }).execute === "function"
      )
    );

    // Outils natifs du mode Automatique. `readUrl` suit `webSearch` : le hint
    // demande de lire la page retenue. La garde renvoie le contrat d'erreur
    // Agent au modèle, sans détail interne.
    const nativeTools = guardNativeChatTools({
      calculator,
      codeExecution,
      dateTime,
      readUrl,
      webSearch,
    });
    const mergedTools = mergePlanningTools({
      custom: customPlugins.tools,
      mcp: wantsMcp ? executableMcpTools : {},
      native: {
        ...(wantsNativeTools ? nativeTools : {}),
      },
      plugin: pluginTools,
    });
    if (mergedTools.collisions.length > 0) {
      console.warn(
        JSON.stringify({
          collisions: mergedTools.collisions,
          event: "planning_tool_collision",
        })
      );
    }

    const toolsSupported = planningToolsSupported({
      modelId: effectiveModel,
      models: catalogModels,
    });
    if (!toolsSupported && toolMode !== "none") {
      console.info(
        `[planning] outils omis model=${effectiveModel} reason=capabilities.tools`
      );
    }

    const candidateIds = Array.from(
      new Set([
        ...(wantsNativeTools ? Object.keys(nativeTools) : []),
        ...agentSkillToolIds,
        ...customPlugins.ids,
        ...(wantsMcp ? Object.keys(executableMcpTools) : []),
      ])
    ).filter((toolId) => Boolean(mergedTools.tools[toolId]));
    const announced = toolsSupported
      ? announcePlanningTools({
          hints: mergeToolHints(getPluginSystemHints()),
          owners: mergedTools.owners,
          toolIds: candidateIds,
          tools: mergedTools.tools,
        })
      : [];
    const modelTools = planningModelToolParams({
      activeIds: announced.map((tool) => tool.id),
      tools: mergedTools.tools,
      toolsSupported: announced.length > 0,
    });
    const instructions = buildChatSystemPrompt({
      addendum: personalBlock,
      artifactsAvailable: announced.length > 0,
      capabilities: {
        attachments: 0,
        memory: null,
        plan: null,
        reasoning: false,
        tools: announced.map((tool) => ({
          description: tool.description,
          id: tool.id,
          kind: tool.kind,
          label: tool.id,
        })),
        toolsSupported: announced.length > 0,
      },
      requestHints: null,
    });

    // Avant l'appel modèle coûteux, vérifier qu'on dispose encore de marge.
    if (abortSignal?.aborted) {
      await releaseScheduledMessageClaim({ id: item.id }).catch(() => {});
      return {
        deferred: true,
        reason: "deadline",
        status: "deferred",
        success: false,
      };
    }

    // Générer la réponse. Une sélection vide omet `tools` et `activeTools` :
    // `activeTools` absent réactiverait tout le plateau.
    const result = await generateText({
      ...(abortSignal ? { abortSignal } : {}),
      ...(modelTools as {
        activeTools?: string[];
        tools?: Record<string, any>;
      }),
      instructions,
      ...createPlanningLoopControls({
        instructions,
        supportsTools: announced.length > 0,
      }),
      messages: await toPlanningModelMessages({
        messages: existingDbMsgs,
        prompt: item.prompt,
      }),
      model: modelInstance,
      ...(effectiveTemp === undefined ? {} : { temperature: effectiveTemp }),
    });

    const outcome = planningExecutionOutcome(result.text);

    // Enregistrer le message assistant, appels d'outils compris.
    await saveMessages({
      messages: [
        {
          attachments: [],
          chatId: targetChatId,
          createdAt: new Date(),
          id: assistantMessageId,
          parts: planningAssistantParts({
            steps: result.steps.map((step) => ({
              toolCalls: step.toolCalls,
              toolResults: step.toolResults,
            })),
            text: outcome.text,
          }),
          role: "assistant",
        },
      ],
    });

    // Décompte tokens, y compris quand la synthèse a échoué : les appels
    // d'outils ont déjà été consommés. Utilise `resolveBillableTotal` et
    // `readReasoningTokens` pour inclure le reasoning sans double comptage.
    const rawUsage = ((result as { totalUsage?: unknown; usage?: unknown })
      .totalUsage ??
      result.usage ??
      {}) as Record<string, unknown>;
    const inputTokens =
      typeof rawUsage.inputTokens === "number"
        ? rawUsage.inputTokens
        : typeof rawUsage.promptTokens === "number"
          ? rawUsage.promptTokens
          : 0;
    const outputTokens =
      typeof rawUsage.outputTokens === "number"
        ? rawUsage.outputTokens
        : typeof rawUsage.completionTokens === "number"
          ? rawUsage.completionTokens
          : 0;
    const reasoningTokens = readReasoningTokens(rawUsage);
    const totalTokens = resolveBillableTotal({
      inputTokens,
      outputTokens,
      reasoningTokens,
      totalTokens:
        typeof rawUsage.totalTokens === "number" ? rawUsage.totalTokens : 0,
    });

    if (totalTokens > 0) {
      await recordTokenUsage({
        // La planification crée sa conversation cible avant l'appel: le lien
        // est donc disponible, contrairement à une exécution qui débiterait
        // avant la persistance du chat.
        chatId: targetChatId,
        chatMode: targetMode,
        chatProjectId: targetProjectId,
        idempotencyKey: `planning:${item.id}:${new Date(item.scheduledAt).toISOString()}`,
        inputTokens,
        isGhostMode: false,
        model: effectiveModel,
        outputTokens,
        reasoningTokens,
        totalTokens,
        userId,
      });
    }

    if (outcome.status === "failed") {
      await setScheduledMessageStatus({
        id: item.id,
        lastError: outcome.lastError,
        resultChatId: targetChatId,
        status: "failed",
      });
      await createNotification({
        body: `Échec de l'envoi planifié « ${item.title}»: ${outcome.lastError}`,
        link: `/chat/${targetChatId}`,
        title: " Échec du message planifié",
        type: "ai_response",
        userId,
      }).catch(() => {});
      return {
        chatId: targetChatId,
        status: "failed",
        success: false,
      };
    }

    // Marquer la planification comme complétée
    await setScheduledMessageStatus({
      executedAt: new Date(),
      id: item.id,
      resultChatId: targetChatId,
      status: "completed",
    });

    // Planification récurrente: reprogrammer la prochaine occurrence au lieu
    // de terminer définitivement. Le moteur est calendaire (migration 0046):
    // la prochaine occurrence est reconstruite depuis l'heure murale de la
    // tâche dans SON fuseau — plus de dérive DST ni de débordement de mois.
    const recurrence = (item.recurrence as PlanningRecurrence) || "none";
    let wakeScheduled: boolean | undefined;
    if (recurrence !== "none") {
      // Si l'exécution a eu lieu à l'heure (ou en léger retard), la suivante
      // part de l'occurrence planifiée pour conserver le rythme, sinon de
      // maintenant — même règle qu'avant la migration.
      const onTime =
        new Date(item.scheduledAt) > new Date(Date.now() - 60 * 60 * 1000);
      const reference = onTime ? new Date(item.scheduledAt) : new Date();
      // Lignes créées avant 0046: les champs calendaires sont NULL et le
      // fallback reconstruit l'heure murale depuis scheduledAt.
      const schedule: RecurrenceSchedule = buildScheduleFromRecord(item, {
        scheduledAt: reference,
      });
      const nextDate = computeNextOccurrence(schedule, reference);
      if (nextDate) {
        await rescheduleRecurringMessage({
          id: item.id,
          nextScheduledAt: nextDate,
        });
        const wakeResult = await planifierReveil({
          deduplicationId: `planning-${item.id}-${nextDate.getTime()}`,
          echeance: nextDate,
          payload: { scheduledMessageId: item.id },
          route: "/api/cron/planning",
        });
        const wake = observeWakeScheduleResult(wakeResult, {
          entityId: item.id,
          kind: "planning",
          route: "/api/cron/planning",
        });
        wakeScheduled = wake.wakeScheduled;
      }
    }

    // Notification in-app
    const recurrenceLabel: Record<string, string> = {
      daily: "quotidien",
      monthly: "mensuel",
      none: "",
      weekly: "hebdomadaire",
    };
    const recurrenceText =
      recurrence === "none"
        ? ""
        : wakeScheduled === false
          ? ` Prochaine exécution (${recurrenceLabel[recurrence]}) enregistrée sans réveil automatique QStash.`
          : ` Prochaine exécution automatique (${recurrenceLabel[recurrence]}) reprogrammée.`;
    await createNotification({
      body:
        `Votre message planifié « ${item.title}» a été exécuté avec succès.` +
        recurrenceText,
      link: `/chat/${targetChatId}`,
      title: " Message planifié exécuté",
      type: "ai_response",
      userId,
    }).catch(() => {});

    return {
      chatId: targetChatId,
      effectiveModel,
      ...(modelResolution.fallbackFromModel
        ? { fallbackFromModel: modelResolution.fallbackFromModel }
        : {}),
      status: "completed",
      success: true,
      ...(wakeScheduled === undefined ? {} : { wakeScheduled }),
    };
  } catch (error: any) {
    if (isAbortDeadlineError(error, abortSignal)) {
      await releaseScheduledMessageClaim({ id: item.id }).catch(() => {});
      return {
        deferred: true,
        reason: "deadline",
        status: "deferred",
        success: false,
      };
    }

    const errorMsg = error?.message || String(error);
    await setScheduledMessageStatus({
      id: item.id,
      lastError: errorMsg,
      status: "failed",
    });

    await createNotification({
      body: `Échec de l'envoi planifié « ${item.title}»: ${errorMsg.slice(0, 100)}`,
      link: "/planning",
      title: " Échec du message planifié",
      type: "ai_response",
      userId: item.userId,
    }).catch(() => {});

    throw error;
  }
}

export interface PlanningTickReport {
  deferredCount: number;
  executedCount: number;
  remainingCount: number;
  results: Array<{ id: string; status: string } & Record<string, unknown>>;
  stoppedEarly: boolean;
  timestamp: string;
  wakeScheduled?: boolean;
}

/**
 * Exécute un tick Planning avec deadline globale (avant `maxDuration=300`),
 * concurrence bornée (3 items max, claims atomiques anti-doublon) et
 * replanification QStash immédiate s'il reste des items dus ou interrompus.
 */
export async function runPlanningTick(options?: {
  budgetMs?: number;
  concurrency?: number;
  deadlineBufferMs?: number;
}): Promise<PlanningTickReport> {
  const { getDueScheduledMessages } = await import("@/lib/db/queries");
  const budgetMs = Math.max(1000, options?.budgetMs ?? PLANNING_TICK_BUDGET_MS);
  const bufferMs = Math.max(
    0,
    options?.deadlineBufferMs ?? PLANNING_TICK_DEADLINE_BUFFER_MS
  );
  const deadline = Date.now() + budgetMs;
  const maxWorkers = Math.max(
    1,
    Math.min(10, options?.concurrency ?? PLANNING_TICK_CONCURRENCY)
  );

  const dueItems = await getDueScheduledMessages();
  const results: Array<
    { id: string; status: string } & Record<string, unknown>
  > = [];
  let executedCount = 0;
  let deferredCount = 0;
  let deadlineDeferredCount = 0;
  let stoppedEarly = false;
  let cursor = 0;

  const tickController = new AbortController();
  const abortAfterMs = Math.max(500, budgetMs - Math.min(5000, bufferMs / 2));
  const timer = setTimeout(() => {
    tickController.abort("planning_tick_deadline");
  }, abortAfterMs);

  try {
    const workerCount = Math.min(maxWorkers, dueItems.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < dueItems.length) {
        if (
          tickController.signal.aborted ||
          Date.now() >= deadline - bufferMs
        ) {
          stoppedEarly = true;
          break;
        }
        const idx = cursor;
        cursor += 1;
        const item = dueItems[idx];
        if (!item) break;
        try {
          const res = await executeScheduledMessage(item.id, {
            abortSignal: tickController.signal,
          });
          results.push({ id: item.id, ...res });
          if ((res as { deferred?: boolean }).deferred) {
            deferredCount += 1;
            if ((res as { reason?: string }).reason === "deadline") {
              deadlineDeferredCount += 1;
              stoppedEarly = true;
            }
          } else {
            executedCount += 1;
          }
        } catch (err: any) {
          results.push({
            error: err?.message || String(err),
            id: item.id,
            status: "failed",
          });
        }
      }
    });
    await Promise.all(workers);
  } finally {
    clearTimeout(timer);
  }

  let remainingCount =
    Math.max(0, dueItems.length - cursor) + deadlineDeferredCount;
  let wakeScheduled: boolean | undefined;

  if (stoppedEarly || dueItems.length >= 20) {
    const leftover = await getDueScheduledMessages().catch(() => []);
    remainingCount = Math.max(remainingCount, leftover.length);
    if (remainingCount > 0 || stoppedEarly) {
      const nextWake = new Date(Date.now() + 2000);
      const wakeResult = await planifierReveil({
        deduplicationId: `planning-overflow-${nextWake.getTime()}`,
        echeance: nextWake,
        payload: { reason: "planning_tick_overflow" },
        route: "/api/cron/planning",
      });
      const wake = observeWakeScheduleResult(wakeResult, {
        entityId: "planning-tick-overflow",
        kind: "planning",
        route: "/api/cron/planning",
      });
      wakeScheduled = wake.wakeScheduled;
    }
  }

  return {
    deferredCount,
    executedCount,
    remainingCount,
    results,
    stoppedEarly,
    timestamp: new Date().toISOString(),
    ...(wakeScheduled === undefined ? {} : { wakeScheduled }),
  };
}
