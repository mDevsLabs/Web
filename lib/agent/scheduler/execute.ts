import "server-only";

import { randomUUID } from "node:crypto";
import { consumeStream, convertToModelMessages } from "ai";
import { resolveAgentExecutionBudget } from "@/lib/agent/budget";
import { buildAgentContext } from "@/lib/agent/context/build";
import { loadAgentProjectContext } from "@/lib/agent/context/project";
import type { ScheduleRule } from "@/lib/agent/contracts";
import type {
  AgentOccurrenceRecord,
  AgentScheduleRecord,
} from "@/lib/agent/db-schema";
import { filterToolsByFlags, getAgentFlags } from "@/lib/agent/flags";
import { checkAgentModelAccess } from "@/lib/agent/gate";
import { createAgentStream } from "@/lib/agent/runtime";
import { scheduleChatId } from "@/lib/agent/scheduler/chat-id";
import { loadAgentSettings, toToolCategories } from "@/lib/agent/settings";
import { listMcpAgentTools } from "@/lib/agent/tools/adapters/mcp";
import {
  getMentionedPluginToolIds,
  listInstalledPluginAgentTools,
  narrowPluginAgentToolsForTask,
} from "@/lib/agent/tools/adapters/plugins";
import { applyToolPermissions } from "@/lib/agent/tools/permissions";
import { listRegisteredAgentTools } from "@/lib/agent/tools/registry";
import { selectAgentTools } from "@/lib/agent/tools/selector";
import type {
  AgentExecutionBudget,
  RegisteredAgentTool,
} from "@/lib/agent/types";
import { resolveModelMaxOutput } from "@/lib/ai/models";
import { fetchModelsForUser } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import {
  getModelEntry,
  isModelAllowedForTier,
  pickDefaultAgentModel,
} from "@/lib/ai/registry";
import { toAgentToolId } from "@/lib/ai/tools/ids";
import { isPaidTier } from "@/lib/auth/plan";
import { reserveWeeklyTokenQuota } from "@/lib/chat/auth";
import { buildMemoryContext } from "@/lib/chat/memory";
import { estimateQuotaReservationTokens } from "@/lib/chat/quota-estimate";
import { intersecterFiltres } from "@/lib/chat/skills";
import { startOccurrence } from "@/lib/db/agent-foundation-queries";
import {
  claimAgentRunExecution,
  createAgentRun,
  getActiveAgentRunByChatId,
  getAgentRunById,
  releaseAgentRunExecution,
  updateAgentRunStatus,
} from "@/lib/db/agent-queries";
import { getUserApiKey } from "@/lib/db/api-keys";
import {
  createNotification,
  getAgentById,
  getChatById,
  getChatSecurity,
  getMcpServersByUserId,
  getMessagesByChatId,
  getSkillById,
  getWeeklyAiTokenUsage,
  saveChat,
  saveMessages,
} from "@/lib/db/queries";
import { getUserPreferences } from "@/lib/db/queries/users";
import { getPersistedTier } from "@/lib/db/users";
import { getTierChatWeeklyLimit } from "@/lib/plans/tier-limits";
import { getProjectAccess } from "@/lib/projects/access";
import { describeTools } from "@/lib/prompts/capabilities";
import type { ChatMessage } from "@/lib/types";
import { generateUUID, getTextFromMessage } from "@/lib/utils";

// Exécution d'une tâche planifiée par le MÊME AgentRuntime que l'API
// interactive (POST /api/agent → createAgentStream). Invariants :
//  - même runtime, mêmes étapes, même timeline, même persistance ;
//  - aucun cookie de session : la clé du modèle vient de la clé API
//    persistée de l'utilisateur, sinon de MAI_API_KEY ;
//  - conversation réelle (table Chat) : les messages du run sont consultables
//    dans l'interface, le run est rattaché à un chatId qui existe ;
//  - reprise : un run actif pour le chat est avancé, jamais dupliqué — une
//    tâche planifiée en attente d'approbation ou de réponse reprend le même
//    run après résolution, et un crash pendant l'exécution aussi.
//
// Différences assumées avec l'API interactive :
//  - pas de streaming HTTP : le flux est consommé côté serveur, la base
//    reste la source de vérité ;
//  - sélection d'outils par règles (pas de routage par modèle hors requête) ;
//  - le token de session est une sentinelle neutre, jamais un secret.

// Clé de session neutre : aucun transport ne reçoit de secret utilisateur en
// cron ; les outils qui l'exigent se désactivent proprement ou passent par
// leur chemin serveur.
const SCHEDULED_SESSION_SENTINEL = "scheduled-run";

const TERMINAL_RUN_STATUSES: ReadonlySet<string> = new Set([
  "cancelled",
  "completed",
  "failed",
  "timed_out",
]);

// Conversation cible : création réelle au premier run du schedule,
// réutilisation aux occurrences suivantes (le chat persiste).
//
// La conversation est identifiée par le SCHEDULE, jamais par le projet :
// l'ancienne version utilisait `projectId` comme `chatId`, si bien que toutes
// les tâches planifiées d'un même projet partageaient — et mélangeaient — leur
// historique (contexte, reprises, approbations).
async function ensureScheduleChat(params: {
  schedule: AgentScheduleRecord;
}): Promise<string> {
  const chatId = scheduleChatId(params.schedule.id);
  const existing = await getChatById({ id: chatId });
  if (existing) {
    // Le propriétaire est revérifié à chaque exécution : un chat ne doit jamais
    // être réutilisé pour un autre utilisateur, même si l'identifiant fuitait.
    if (existing.userId !== params.schedule.userId) {
      throw new Error(
        "Conversation de tâche planifiée appartenant à un autre utilisateur."
      );
    }
    // Défense en profondeur : une tâche planifiée n'a pas de cookie de
    // déverrouillage. Une conversation sécurisée ne doit pas être alimentée
    // silencieusement par un tick.
    const security = await getChatSecurity({ chatId });
    if (security) {
      throw new Error(
        "Conversation de tâche planifiée sécurisée : exécution refusée."
      );
    }
    return chatId;
  }
  if (params.schedule.projectId) {
    // R-04b (défense en profondeur) : ne jamais créer de conversation dans un
    // projet si le propriétaire du schedule n'y a plus accès.
    const projectAccess = await getProjectAccess({
      projectId: params.schedule.projectId,
      userEmail: "",
      userId: params.schedule.userId,
    });
    if (!projectAccess) {
      throw new Error("Accès au projet associé refusé ou révoqué.");
    }
  }
  await saveChat({
    id: chatId,
    mode: "agent",
    projectId: params.schedule.projectId,
    tags: ["agent", "planifié"],
    title: params.schedule.title,
    userId: params.schedule.userId,
    visibility: "private",
  });
  return chatId;
}

export type ScheduledRunExecution =
  | { finalStatus: string; outcome: "executed"; runId: string }
  | {
      outcome: "awaiting_resolution";
      runId: string;
      status: "waiting_for_approval" | "waiting_for_user";
    }
  | { finalStatus: string; outcome: "already_done"; runId: string }
  | { outcome: "failed"; reason: string; runId: string | null }
  | { outcome: "no_tools"; reason?: string; runId: string | null };

export async function executeScheduledRun(params: {
  abortSignal?: AbortSignal;
  occurrence: AgentOccurrenceRecord | null;
  schedule: AgentScheduleRecord;
}): Promise<ScheduledRunExecution> {
  const flags = getAgentFlags();
  if (!flags["agent.enabled"]) {
    return { outcome: "no_tools", runId: null };
  }
  const schedule = params.schedule;
  const userId = schedule.userId;

  // 1. Forfait persisté et quota hebdomadaire (fail-closed) : si le forfait ou
  // l'usage est illisible en base, on diffère sans exécuter gratuitement.
  const persisted = await getPersistedTier({ userId });
  if (!persisted.ok) {
    console.warn(
      JSON.stringify({
        event: "agent_scheduler_tier_unavailable",
        reason: persisted.reason,
        userId,
      })
    );
    return {
      outcome: "no_tools",
      reason: "Impossible de vérifier votre forfait pour le moment.",
      runId: null,
    };
  }
  const tier = persisted.tier;
  if (!isPaidTier(tier)) {
    return {
      outcome: "no_tools",
      reason: "Un forfait payant est requis pour les tâches Agent planifiées.",
      runId: null,
    };
  }
  const budget: AgentExecutionBudget = resolveAgentExecutionBudget({ tier });
  const weeklyUsage = await getWeeklyAiTokenUsage({ userId });
  if (weeklyUsage === null) {
    console.warn(
      JSON.stringify({
        event: "agent_scheduler_quota_unavailable",
        userId,
      })
    );
    return {
      outcome: "no_tools",
      reason: "Impossible de vérifier votre quota hebdomadaire pour le moment.",
      runId: null,
    };
  }
  const baseWeeklyLimit = getTierChatWeeklyLimit(tier);
  let weeklyLimit = baseWeeklyLimit;
  if (baseWeeklyLimit > 0) {
    try {
      const [{ getRawClient }, { getUserQuotaBoost }] = await Promise.all([
        import("@/lib/db/queries/connection"),
        import("@/lib/site/tiers"),
      ]);
      const sql = getRawClient();
      if (sql) {
        weeklyLimit =
          baseWeeklyLimit +
          Math.max(0, await getUserQuotaBoost(sql, userId, "mai"));
      }
    } catch (error) {
      // Repli sur la limite de base sans boost si la lecture échoue.
      console.warn(
        JSON.stringify({
          event: "agent_scheduler_quota_boost_unavailable",
          message: error instanceof Error ? error.message : "unknown",
        })
      );
    }
  }
  if (weeklyUsage >= weeklyLimit) {
    return {
      outcome: "no_tools",
      reason: "Quota hebdomadaire de tokens atteint.",
      runId: null,
    };
  }

  // 1b. R-04b : revalidation fail-closed de l'accès au projet associé avant
  // toute création ou réutilisation de conversation. Si l'accès a été révoqué
  // depuis la création du schedule, l'exécution échoue explicitement (jamais
  // d'exécution silencieuse « sans projet » ni d'injection dans un projet tiers).
  if (schedule.projectId) {
    const projectAccess = await getProjectAccess({
      projectId: schedule.projectId,
      userEmail: "",
      userId,
    });
    if (!projectAccess) {
      const denyReason =
        "Accès au projet associé refusé ou révoqué : exécution annulée.";
      console.warn(
        JSON.stringify({
          event: "agent_scheduler_project_access_denied",
          projectId: schedule.projectId,
          scheduleId: schedule.id,
          userId,
        })
      );
      await createNotification({
        body: `La tâche planifiée « ${schedule.title} » n'a pas pu s'exécuter : ${denyReason}`,
        link: "/agent",
        title: "Tâche Agent planifiée en échec",
        type: "agent_run_failed",
        userId,
      }).catch(() => {});
      return {
        outcome: "failed",
        reason: denyReason,
        runId: null,
      };
    }
  }

  // 2. Conversation réelle : source de vérité du chatId, avant tout run.
  const chatId = await ensureScheduleChat({ schedule });

  // 3. Création ou reprise du run. Un run actif pour ce chat est AVANCÉ,
  // jamais dupliqué ; l'occurrence porteuse d'un runId terminal est déjà
  // réalisée (crash après exécution, avant clôture) : rien à relancer.
  const activeRun = await getActiveAgentRunByChatId({ chatId });
  if (params.occurrence?.runId) {
    const prior = await getAgentRunById({
      id: params.occurrence.runId,
      userId,
    }).catch(() => null);
    if (prior && TERMINAL_RUN_STATUSES.has(prior.status)) {
      return {
        finalStatus: prior.status,
        outcome: "already_done",
        runId: prior.id,
      };
    }
    if (activeRun && activeRun.id !== params.occurrence.runId) {
      throw new Error("L'occurrence est liée à un autre run actif.");
    }
  }

  // 4. Messages existants du chat : la reprise repart de l'historique
  // persisté. Nouvelle occurrence : la consigne est d'abord persistée comme
  // message utilisateur — la conversation raconte la même chose que le run.
  const priorRows = await getMessagesByChatId({ id: chatId });
  // Les lignes lues proviennent de saveMessages (parts sérialisés par le
  // runtime lui-même) : relecture typée par un seul point de conversion.
  const existingMessages: ChatMessage[] = priorRows.map((row) => ({
    id: row.id,
    parts: row.parts as ChatMessage["parts"],
    role: row.role as ChatMessage["role"],
  }));
  const resuming = Boolean(activeRun ?? params.occurrence?.runId);
  const isContinuation = resuming || existingMessages.length > 0;

  // 4b. Modèle : résolu sur le catalogue Neon de l'utilisateur (`fetchModelsForUser`),
  // avec le même refus ferme que la route interactive si le modèle configuré
  // n'est plus autorisé ou disponible (jamais de repli silencieux).
  const userApiKey = await getUserApiKey(userId);
  const [models, settings] = await Promise.all([
    fetchModelsForUser({ apiKey: userApiKey, userId }),
    loadAgentSettings({ userId }).catch(() => null),
  ]);

  const requestedModelId = schedule.modelId?.trim();
  const matchedCatalogModel = requestedModelId
    ? models.find(
        (model) =>
          model.id === requestedModelId ||
          model.id.toLowerCase() === requestedModelId.toLowerCase()
      )
    : undefined;

  if (requestedModelId && !matchedCatalogModel) {
    const denyMessage = `Le modèle « ${requestedModelId} » n'est plus disponible dans votre catalogue ou n'est pas autorisé pour votre forfait.`;
    console.warn(
      JSON.stringify({
        event: "agent_scheduler_model_denied",
        reason: "not_in_user_catalog",
        requestedModelId,
        scheduleId: schedule.id,
        tier,
        userId,
      })
    );
    await createNotification({
      body: `La tâche planifiée « ${schedule.title} » n'a pas pu s'exécuter : ${denyMessage}`,
      link: "/agent",
      title: "Tâche Agent planifiée refusée",
      type: "agent_run_failed",
      userId,
    }).catch(() => {});
    return {
      outcome: "no_tools",
      reason: denyMessage,
      runId: activeRun?.id ?? null,
    };
  }

  const candidateModelId =
    matchedCatalogModel?.id ??
    pickDefaultAgentModel(models, settings?.defaultModel ?? null, tier);
  const resolvedCatalogModel =
    matchedCatalogModel ??
    models.find((model) => model.id === candidateModelId);
  const resolvedModelEntry = getModelEntry(candidateModelId, models);
  const modelAccess = checkAgentModelAccess({
    entry: resolvedModelEntry,
    flags,
    modelId: resolvedModelEntry.id,
    tier,
  });
  const tierAllowed = isModelAllowedForTier(resolvedModelEntry.id, tier, {
    fournisseur: resolvedCatalogModel?.fournisseur,
    isFree: resolvedCatalogModel?.isFree,
  });

  if (modelAccess.error || !tierAllowed) {
    const denyMessage =
      modelAccess.error ??
      `Le modèle « ${resolvedModelEntry.name} » n'est pas disponible avec votre forfait.`;
    console.warn(
      JSON.stringify({
        event: "agent_scheduler_model_denied",
        reason: modelAccess.error ? "agent_model_access" : "tier_denied",
        requestedModelId: requestedModelId || candidateModelId,
        scheduleId: schedule.id,
        tier,
        userId,
      })
    );
    await createNotification({
      body: `La tâche planifiée « ${schedule.title} » n'a pas pu s'exécuter : ${denyMessage}`,
      link: "/agent",
      title: "Tâche Agent planifiée refusée",
      type: "agent_run_failed",
      userId,
    }).catch(() => {});
    return {
      outcome: "no_tools",
      reason: denyMessage,
      runId: activeRun?.id ?? null,
    };
  }

  const resolvedModelId = resolvedModelEntry.id;
  const model = getLanguageModel(resolvedModelId, {
    apiKey: userApiKey,
    fournisseur: resolvedCatalogModel?.fournisseur ?? null,
    userId,
  });

  const task = schedule.instructions.trim();
  if (!resuming) {
    const userMessageId = generateUUID();
    await saveMessages({
      messages: [
        {
          attachments: [],
          chatId,
          createdAt: new Date(),
          id: userMessageId,
          parts: [{ text: task, type: "text" }],
          role: "user",
        },
      ],
    });
    existingMessages.push({
      id: userMessageId,
      parts: [{ text: task, type: "text" }],
      role: "user",
    });
  }

  // 6. Outils : registre complet, sélection par règles, puis permissions.
  // Sans approbations activées, les outils à approbation sont retirés — une
  // confirmation ne devient jamais une exécution silencieuse. Sur reprise,
  // les outils du run sont réutilisés tels quels (snapshot persisté).
  // Outils MCP : serveurs activés de l'utilisateur, sous le drapeau agent.mcp.
  const pluginAgentContext = flags["agent.plugins"]
    ? await listInstalledPluginAgentTools({ tier, userId }).catch(
        (error: unknown) => {
          console.warn(
            JSON.stringify({
              event: "agent_plugin_registry_unavailable",
              message: error instanceof Error ? error.message : "unknown",
            })
          );
          return { pluginIds: [], tools: [] };
        }
      )
    : { pluginIds: [], tools: [] };
  const registeredTools = [
    ...listRegisteredAgentTools(),
    ...pluginAgentContext.tools,
  ];
  const scheduledAgent = schedule.agentId
    ? await getAgentById({ id: schedule.agentId, userId }).catch(() => null)
    : null;
  const scheduledMcpServerIds = Array.isArray(scheduledAgent?.mcpServerIds)
    ? (scheduledAgent.mcpServerIds as string[])
    : [];
  const scheduledSkillIds = Array.isArray(scheduledAgent?.skillIds)
    ? (scheduledAgent.skillIds as string[]).filter(
        (skillId) => typeof skillId === "string"
      )
    : [];
  const scheduledSkills = (
    await Promise.all(
      scheduledSkillIds.map((skillId) =>
        getSkillById({ id: skillId, userId }).catch(() => null)
      )
    )
  ).filter(
    (item): item is NonNullable<typeof item> =>
      item !== null && item.isEnabled !== false
  );
  const scheduledSkillInstructions = scheduledSkills
    .map((skill) => skill?.instructions?.trim())
    .filter((instructions): instructions is string => Boolean(instructions));
  const scheduledSkillToolIds = new Set(
    scheduledSkills
      .flatMap((skill) =>
        Array.isArray(skill?.tools) ? (skill.tools as string[]) : []
      )
      .filter((toolId) => toolId !== "mcp")
      .map((toolId) => toAgentToolId(toolId) ?? toolId)
  );
  const scheduledSkillMcpServerIds = Array.from(
    new Set(
      scheduledSkills.flatMap((skill) =>
        Array.isArray(skill?.mcpServerIds)
          ? (skill.mcpServerIds as string[])
          : []
      )
    )
  );
  const effectiveMcpServerIds = Array.from(
    new Set([...scheduledMcpServerIds, ...scheduledSkillMcpServerIds])
  );
  // C-14 : composer les filtres d'outils MCP par intersection stricte
  // (fail-closed) exactement comme le chat interactif.
  const rawSkillFilters = scheduledSkills.map((skill) => {
    const raw = (skill as { mcpToolFilter?: unknown }).mcpToolFilter;
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "object" || Array.isArray(raw)) {
      return Object.fromEntries(
        effectiveMcpServerIds.map((id) => [id, null] as const)
      );
    }
    return raw as Record<string, string[] | null>;
  });
  const scheduledSkillMcpToolFilter = intersecterFiltres(rawSkillFilters);

  const baselineTools: RegisteredAgentTool[] = filterToolsByFlags(
    flags["agent.mcp"]
      ? [
          ...registeredTools,
          ...(await getMcpServersByUserId({ userId })
            .then((servers) =>
              listMcpAgentTools({
                mcpToolFilter: scheduledSkillMcpToolFilter,
                serverIds: effectiveMcpServerIds,
                servers,
                userId,
              })
            )
            .catch(() => [])),
        ]
      : registeredTools,
    flags
  );
  const continuationSnapshot =
    activeRun?.toolPolicySnapshot &&
    typeof activeRun.toolPolicySnapshot === "object"
      ? (activeRun.toolPolicySnapshot as Record<string, string>)
      : null;
  let selectedTools = continuationSnapshot
    ? baselineTools.filter((tool) => tool.id in continuationSnapshot)
    : (
        await selectAgentTools({
          capabilities: {
            files: false,
            tools: resolvedModelEntry.capabilities.tools,
          },
          enabledCategories: toToolCategories(
            schedule.config.enabledCategories as string[] | null | undefined
          ),
          mode: "auto",
          task,
          tools: baselineTools,
          userTier: tier,
        })
      ).tools;
  if (!continuationSnapshot) {
    selectedTools = narrowPluginAgentToolsForTask(
      task,
      selectedTools,
      pluginAgentContext.pluginIds
    );
  }
  if (!continuationSnapshot) {
    for (const toolId of getMentionedPluginToolIds(
      task,
      pluginAgentContext.pluginIds
    )) {
      if (!selectedTools.some((tool) => tool.id === toolId)) {
        const forced = baselineTools.find((tool) => tool.id === toolId);
        if (forced) selectedTools = [...selectedTools, forced];
      }
    }
    for (const tool of baselineTools) {
      if (
        scheduledSkillToolIds.has(tool.id) &&
        !selectedTools.some((selected) => selected.id === tool.id)
      ) {
        selectedTools = [...selectedTools, tool];
      }
    }
  }
  const permissions = applyToolPermissions({
    autonomy: schedule.config.autonomy,
    overrides: settings?.toolPolicies ?? {},
    tools: selectedTools,
  });
  const approvalsEnabled = flags["agent.approvals"] ?? true;
  const enabledTools = approvalsEnabled
    ? permissions.enabledTools
    : permissions.enabledTools.filter(
        (tool) => permissions.snapshot[tool.id] === "auto"
      );
  const approvalRequiredToolIds = approvalsEnabled
    ? permissions.approvalRequiredToolIds
    : [];
  if (enabledTools.length === 0) {
    return { outcome: "no_tools", runId: activeRun?.id ?? null };
  }

  if (params.abortSignal?.aborted) {
    throw new Error(
      "Délai technique du planificateur dépassé avant la création du run."
    );
  }

  // 7. Réservation atomique de quota + création/reprise du run.
  const quotaReservation = await reserveWeeklyTokenQuota({
    message: "Quota hebdomadaire de tokens atteint.",
    reserveTokens: estimateQuotaReservationTokens({
      modelMaxOutput: resolveModelMaxOutput(resolvedModelId, models),
      prompt: task,
    }),
    tier,
    userId,
  });
  if (quotaReservation.response) {
    return {
      outcome: "no_tools",
      reason: "Quota hebdomadaire de tokens atteint.",
      runId: activeRun?.id ?? null,
    };
  }

  let run: Awaited<ReturnType<typeof createAgentRun>> | null = null;
  let executionOwner: string | null = null;
  let leaseClaimed = false;
  let createdNewRun = false;
  const previousRunStatus = activeRun?.status ?? null;
  let streamConsumed = false;

  try {
    run =
      activeRun ??
      (await createAgentRun({
        autonomy: schedule.config.autonomy,
        budget,
        chatId,
        messageId: null,
        model: resolvedModelId,
        plan: null,
        reasoningLevel: schedule.config.reasoningLevel,
        status: "running",
        toolPolicySnapshot: permissions.snapshot,
        userId,
      }));
    if (!activeRun) {
      createdNewRun = true;
    }
    executionOwner = randomUUID();
    if (
      !(await claimAgentRunExecution({ id: run.id, owner: executionOwner }))
    ) {
      if (createdNewRun) {
        await updateAgentRunStatus({
          completedAt: new Date(),
          error: "Impossible de réserver le run planifié nouvellement créé.",
          id: run.id,
          onlyIfActive: true,
          status: "failed",
          stopReason: "startup_error",
        }).catch(() => {});
      }
      throw new Error("Run planifié déjà réservé par une autre exécution.");
    }
    leaseClaimed = true;

    if (params.occurrence) {
      await startOccurrence({
        id: params.occurrence.id,
        now: new Date(),
        runId: run.id,
        workerId: params.occurrence.claimedBy,
      });
    }

    // 8. Contexte projet, mémoire et instructions du compte : mêmes sources
    // que l'API interactive. Un run planifié sans ces instructions ignorait
    // le vouvoiement ou le ton demandé dans les préférences.
    const [projectContext, memoryContext, prefs] = await Promise.all([
      loadAgentProjectContext({
        modelId: resolvedModelId,
        projectId: schedule.projectId,
        userEmail: "",
        userId,
      }),
      buildMemoryContext({
        effectiveAgentId: schedule.agentId,
        effectiveProjectId: schedule.projectId,
        isGhostMode: false,
        tier,
        userId,
      }),
      getUserPreferences(userId).catch(() => null),
    ]);
    const instructionsCompte =
      prefs?.enabled && prefs.customInstructions.trim().length > 0
        ? prefs.customInstructions
        : null;
    const agentContext = await buildAgentContext({
      assistantInstructions: null,
      attachments: [],
      autonomy: schedule.config.autonomy,
      chatInstructions: schedule.instructions,
      contextWindow: resolvedModelEntry.capabilities.contextWindow,
      memoryBlock:
        [memoryContext.userMemoryBlock, memoryContext.projectMemoryBlock]
          .filter(Boolean)
          .join("\n\n") || null,
      memoryWritable: memoryContext.memoryAllowAdd,
      messages: await convertToModelMessages(existingMessages),

      plan: activeRun?.plan ?? null,
      project: projectContext,
      reasoningLevel: schedule.config.reasoningLevel,
      reasoningSupported: resolvedModelEntry.capabilities.reasoning,
      sessionToken: SCHEDULED_SESSION_SENTINEL,
      skillInstructions: scheduledSkillInstructions.join("\n\n") || null,
      task,
      tools: describeTools(enabledTools),
      toolsSupported: resolvedModelEntry.capabilities.tools,
      userId,
      userInstructions: instructionsCompte,
    });

    await updateAgentRunStatus({
      executionOwner,
      id: run.id,
      status: "running",
    });

    // 9. Exécution par le runtime standard : toute la persistance (steps,
    // checkpoints, messages, statut final, usage, événements métier) est celle
    // du runtime — identique à un run interactif.
    const stream = createAgentStream({
      abortSignal: params.abortSignal,
      agentId: schedule.agentId,
      approvalRequiredToolIds,
      budget,

      chatId,
      checkpoint: activeRun?.checkpoint?.duration ?? null,
      context: agentContext,
      executionOwner,
      existingMessages,
      firstUserMessageForTitle: null,
      flags,
      isContinuation,
      model,
      modelId: resolvedModelId,
      plan: activeRun?.plan ?? null,
      projectId: schedule.projectId,
      quotaReservation,
      reasoningLevel: schedule.config.reasoningLevel,
      revision: activeRun?.revision ?? undefined,
      runId: run.id,
      sendReasoning: false,
      sessionToken: SCHEDULED_SESSION_SENTINEL,
      shouldRenameAfterFirst: false,
      startedAt: Date.now(),
      startStepIndex: activeRun?.stepCount ?? 0,
      supportsToolChoice: resolvedModelEntry.capabilities.toolChoice,
      task,
      // Une tâche planifiée n'a pas d'utilisateur devant l'écran pour activer une
      // option : la liste de tâches n'est jamais rendue pour ces runs.
      tasksEnabled: activeRun?.tasksEnabled === true,
      tier,
      tools: enabledTools,
      userEmail: "",

      userId,
    });
    streamConsumed = true;
    await consumeStream({ onError: () => {}, stream }).catch(() => {});

    // 10. Statut final relu depuis la base (jamais déduit du flux) : une
    // attente (approbation, question) persiste son statut pour la reprise.
    const finalRow = await getAgentRunById({ id: run.id, userId }).catch(
      () => null
    );
    let finalStatus = finalRow?.status ?? "failed";
    if (
      params.abortSignal?.aborted &&
      ["queued", "running", "waiting_for_tool"].includes(finalStatus)
    ) {
      finalStatus = "timed_out";
      await updateAgentRunStatus({
        completedAt: new Date(),
        error: "Délai technique du planificateur dépassé.",
        executionOwner,
        id: run.id,
        onlyIfActive: true,
        status: "timed_out",
        stopReason: "scheduler_deadline",
      });
      console.warn(
        JSON.stringify({
          event: "agent_schedule_run_timed_out",
          occurrenceId: params.occurrence?.id ?? null,
          runId: run.id,
        })
      );
    }
    if (["queued", "running", "waiting_for_tool"].includes(finalStatus)) {
      finalStatus = "failed";
      await updateAgentRunStatus({
        completedAt: new Date(),
        error: "Le flux planifié s'est interrompu avant la clôture du run.",
        executionOwner,
        id: run.id,
        onlyIfActive: true,
        status: "failed",
        stopReason: "stream_incomplete",
      });
    }
    if (
      finalStatus === "waiting_for_approval" ||
      finalStatus === "waiting_for_user"
    ) {
      return {
        outcome: "awaiting_resolution",
        runId: run.id,
        status: finalStatus,
      };
    }
    return { finalStatus, outcome: "executed", runId: run.id };
  } catch (error) {
    if (leaseClaimed && run && executionOwner && !streamConsumed) {
      if (createdNewRun) {
        await updateAgentRunStatus({
          completedAt: new Date(),
          error: "Le démarrage du run planifié a échoué avant l'exécution.",
          executionOwner,
          id: run.id,
          onlyIfActive: true,
          status: "failed",
          stopReason: "startup_error",
        }).catch(() => {});
      } else if (previousRunStatus) {
        await updateAgentRunStatus({
          executionOwner,
          id: run.id,
          onlyIfActive: true,
          status: previousRunStatus,
        }).catch(() => {});
      }
    }
    throw error;
  } finally {
    await quotaReservation.release().catch(() => {});
    if (leaseClaimed && run && executionOwner) {
      await releaseAgentRunExecution({
        id: run.id,
        owner: executionOwner,
      }).catch(() => {});
    }
  }
}

// Export de confort pour les tests de contrat du scheduler.
export type ScheduleRuleLike = ScheduleRule;
export { getTextFromMessage };
