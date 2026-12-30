import { randomUUID } from "node:crypto";
import { convertToModelMessages } from "ai";
import { applyIncomingApprovalDecisions } from "@/lib/agent/approvals/incoming";
import { resolveAgentExecutionBudget } from "@/lib/agent/budget";
import { buildAgentContext } from "@/lib/agent/context/build";
import {
  collectAttachments,
  validateAttachmentsAgainstModel,
} from "@/lib/agent/context/files";
import { loadAgentProjectContext } from "@/lib/agent/context/project";
import {
  type AgentTierFailure,
  agentTierFailureResponse,
  checkAgentAccess,
  checkAgentModelAccess,
  reserveAgentWeeklyQuota,
  resolveAgentReasoning,
} from "@/lib/agent/gate";
import { buildAgentOneShotInstructions } from "@/lib/agent/instructions";
import { ensureAgentNotificationsInstalled } from "@/lib/agent/notifications/install";
import {
  createAgentStream,
  createAgentStreamResponse,
} from "@/lib/agent/runtime";
import { loadAgentSettings } from "@/lib/agent/settings";
import { familyForCategory } from "@/lib/agent/tools/selector/families";
import type { AgentRunStatus, ToolPermission } from "@/lib/agent/types";
import { injectUserInputAnswers } from "@/lib/agent/user-input/inject";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { createReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import {
  getModelEntry,
  isAgentCompatible,
  isModelAllowedForTier,
  pickDefaultAgentModel,
} from "@/lib/ai/registry";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { authenticateChatRequest, enforceChatRateLimit } from "@/lib/chat/auth";
import { buildChatContext } from "@/lib/chat/context";
import { buildMemoryContext } from "@/lib/chat/memory";
import {
  claimAgentRunExecution,
  createAgentRun,
  createAgentStep,
  getActiveAgentRunByChatId,
  getAgentRunByMessageId,
  releaseAgentRunExecution,
  updateAgentRunStatus,
} from "@/lib/db/agent-queries";
import { getAnsweredAgentUserInputsForRun } from "@/lib/db/agent-user-input-queries";
import {
  getMessageById,
  getUserPreferences,
  saveMessages,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { normalizeTierKey } from "@/lib/plans/tier-limits";
import { describeTools } from "@/lib/prompts/capabilities";
import { PLAN_CLOUD_SYSTEM_PROMPT } from "@/lib/prompts/plan";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";
import {
  buildPlanExecutionOverride,
  guardIncomingMessageReplay,
  lastUserText,
  resolveCompactedContextSummary,
  resolveGuidedResumeContext,
} from "./helpers";
import { type AgentRequestBody, agentRequestBodySchema } from "./schema";
import { resolveAgentToolsForRequest } from "./tool-selection";

export const maxDuration = 300;

// Le client ne fait jamais autorité : l'accès, le modèle, les fichiers, les
// outils et leurs permissions sont tous revérifiés ici, côté serveur.
export async function POST(request: Request) {
  let body: AgentRequestBody;

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    body = agentRequestBodySchema.parse(bodyResult.data);
  } catch {
    return errorResponse("invalid_request", {
      message: "Requête Agent invalide.",
    });
  }

  let quotaReservation: Awaited<
    ReturnType<typeof reserveAgentWeeklyQuota>
  > | null = null;
  let quotaHandedOff = false;
  let createdRunId: string | null = null;
  let claimedRunId: string | null = null;
  let claimedExecutionOwner: string | null = null;
  let activeRunPreviousStatus: AgentRunStatus | null = null;
  try {
    ensureAgentNotificationsInstalled();

    const { auth, error, tierFailure } = await authenticateChatRequest();
    if (error === "forbidden") {
      console.warn("[agent-access] rejected guard=botid code=access_denied");
      return errorResponse("access_denied");
    }
    if (error === "unauthorized") {
      if (tierFailure) {
        return agentTierFailureResponse(tierFailure as AgentTierFailure);
      }
      return errorResponse("auth_required");
    }
    if (!auth) {
      return errorResponse("auth_required");
    }
    await enforceChatRateLimit(request, auth.userId);

    if (body.isGhostMode) {
      return errorResponse("invalid_request", {
        message: "Le mode Fantôme n'est pas disponible avec Agent.",
      });
    }

    const incomingMessageId =
      (body.message as { id?: string } | undefined)?.id ?? null;
    const replayError = await guardIncomingMessageReplay({
      chatId: body.id,
      incomingMessageId,
      truncateAfterMessageId: body.truncateAfterMessageId,
      userId: auth.userId,
    });
    if (replayError) {
      return replayError;
    }

    const requestedMode = body.mode === "plan" ? "plan" : "agent";
    const access = checkAgentAccess(auth, { mode: requestedMode });
    if (!access.allowed) {
      return access.response;
    }
    const quotaCheck = await reserveAgentWeeklyQuota(auth);
    quotaReservation = quotaCheck;
    if (quotaCheck.response) {
      return quotaCheck.response;
    }
    const { flags, tier } = access;

    const [models, settings, userPrefs] = await Promise.all([
      fetchUserModels({ tier }),
      loadAgentSettings({ userId: auth.userId }),
      getUserPreferences(auth.userId).catch(() => null),
    ]);
    const requested = getModelEntry(body.modelId, models);
    const requestedModelExists = models.some(
      (model) => model.id === body.modelId
    );
    const resolvedModel =
      requestedModelExists &&
      requested.capabilities.tools &&
      isAgentCompatible(requested) &&
      isModelAllowedForTier(requested.id, tier, {
        fournisseur: requested.fournisseur,
        isFree: requested.isFree,
        minTier: requested.promo?.minTier ?? null,
        promo: requested.promo ?? null,
      })
        ? requested.id
        : pickDefaultAgentModel(models, settings.defaultModel, tier);

    if (resolvedModel !== body.modelId) {
      console.info(
        JSON.stringify({
          event: "agent_model_resolved",
          modelId: resolvedModel,
          requestedModelId: body.modelId,
        })
      );
    }
    const resolvedEntry = getModelEntry(resolvedModel, models);
    const modelAccess = checkAgentModelAccess({
      entry: resolvedEntry,
      flags,
      modelId: resolvedEntry.id,
      tier,
    });
    if (modelAccess.error) {
      console.warn(
        `[agent-access] rejected guard=model code=model_access_denied requestedInUserCatalog=${requested.id === body.modelId}`
      );
      return errorResponse("model_access_denied", {
        message: modelAccess.error,
      });
    }
    const capabilities = modelAccess.capabilities;

    const ctx = await buildChatContext(request, auth, {
      agentId: body.assistantId ?? null,
      enabledTools: [],
      id: body.id,
      isGhostMode: false,
      message: (body.message as ChatMessage | undefined) ?? null,
      messages: (body.messages as ChatMessage[] | undefined) ?? null,
      mode: requestedMode,
      pendingPrompt: null,
      persistIncomingMessage: false,
      projectId: body.projectId,
      selectedAgentId: body.assistantId ?? null,
      selectedChatMode: requestedMode,
      selectedChatModel: resolvedModel,
      selectedVisibilityType: body.visibility,
      skipContextCompaction: true,
      skillId: body.skillId,
      skillParams: body.skillParams,
      tags: [requestedMode],
      truncateAfterMessageId: body.truncateAfterMessageId ?? null,
    });

    if (ctx.chat && ctx.chat.mode !== requestedMode) {
      return errorResponse("invalid_request", {
        message:
          "Le mode d'une conversation est fixe : impossible de changer de mode sur ce fil.",
        status: 409,
      });
    }
    const isPlanMode = requestedMode === "plan";

    const memoryContext = await buildMemoryContext({
      effectiveAgentId: ctx.effectiveAgentId,
      effectiveProjectId: ctx.effectiveProjectId,
      isGhostMode: false,
      tier,
      userId: ctx.userId,
    });

    const attachments = collectAttachments(
      (body.message as ChatMessage | undefined) ?? null
    );
    const supportsFiles =
      capabilities.file || capabilities.image || capabilities.vision;
    if (
      attachments.length > 0 &&
      (!supportsFiles || capabilities.maxFiles <= 0)
    ) {
      return errorResponse("unsupported_media_type", {
        message:
          "Ce modèle ne prend pas en charge les fichiers. Choisissez un autre modèle ou retirez les pièces jointes.",
      });
    }
    if (attachments.length > capabilities.maxFiles) {
      return errorResponse("invalid_request", {
        message: `Ce modèle accepte au maximum ${capabilities.maxFiles} fichiers (${attachments.length} fournis).`,
      });
    }
    const mediaValidation = validateAttachmentsAgainstModel({
      attachments,
      capabilities,
    });
    if (mediaValidation.error) {
      return errorResponse("unsupported_media_type", {
        message: mediaValidation.error,
      });
    }

    const effectiveFallbackReasoning =
      settings.reasoningLevel ??
      (userPrefs as { reasoningLevel?: unknown } | null)?.reasoningLevel ??
      "medium";
    const reasoning = resolveAgentReasoning({
      capabilities,
      fallback: effectiveFallbackReasoning as any,
      flags,
      requested: body.reasoningLevel,
    });
    const reasoningLevel = reasoning.requested;
    const autonomy = "standard" as const;
    const budget = resolveAgentExecutionBudget({ tier });

    const isContinuation = Boolean(body.messages);
    const messageId = (body.message as { id?: string } | undefined)?.id ?? null;
    if (!isContinuation && messageId) {
      const replay = await getAgentRunByMessageId({
        chatId: ctx.id,
        messageId,
      });
      if (replay) {
        return Response.json(
          { code: "existing_run", runId: replay.id, status: replay.status },
          { status: 409 }
        );
      }
    }
    const activeRun = isContinuation
      ? await getActiveAgentRunByChatId({ chatId: ctx.id })
      : null;
    if (isContinuation && !activeRun) {
      return errorResponse("conflict", {
        message: "Aucun run actif à reprendre dans cette conversation.",
      });
    }
    if (!isContinuation) {
      const active = await getActiveAgentRunByChatId({ chatId: ctx.id });
      if (active) {
        return Response.json(
          { code: "active_run_conflict", runId: active.id },
          { status: 409 }
        );
      }
    }

    let resumeSummary: string | null = null;
    let parentRunId: string | null = null;
    if (body.resumeFromRunId) {
      const guided = await resolveGuidedResumeContext({
        chatId: ctx.id,
        guidedResumeEnabled: Boolean(flags["agent.guidedResume"]),
        isContinuation,
        resumeFromRunId: body.resumeFromRunId,
        userId: ctx.userId,
      });
      if (!guided.ok) {
        return guided.errorResponse;
      }
      parentRunId = guided.parentRunId;
      resumeSummary = guided.resumeSummary;
    }

    const task = isContinuation
      ? lastUserText(body.messages)
      : (getTextFromMessage((body.message as ChatMessage) ?? null) ?? "");

    if (!task.trim()) {
      return errorResponse("invalid_request", {
        message: "Décrivez la tâche à confier à Agent.",
      });
    }

    const oneShotOptions = isContinuation
      ? null
      : isPlanMode
        ? {
            audio: false,
            image: false,
            memory: false,
            tasks: true,
            web: body.forceWeb === true,
          }
        : {
            audio: body.audioEnabled === true,
            image: body.imageEnabled === true,
            memory: body.memoryEnabled === true,
            tasks: body.tasksEnabled === true,
            web: body.forceWeb === true,
          };

    const { approvalRequiredToolIds, enabledTools, snapshot } =
      await resolveAgentToolsForRequest({
        agentMcpServerIds: ctx.agentMcpServerIds,
        autonomy,
        bodyEnabledCategories: body.enabledCategories,
        bodyToolMode: body.toolMode,
        chatId: ctx.id,
        continuationSnapshot: activeRun
          ? (activeRun.toolPolicySnapshot as Record<string, ToolPermission>)
          : null,
        flags,
        hasParentChat: Boolean(ctx.chat?.parentChatId),
        isPlanMode,
        oneShotOptions,
        parentChatId: ctx.chat?.parentChatId,
        sessionToken: ctx.sessionToken,
        settingsEnabledCategories: settings.enabledCategories,
        settingsToolPolicies: settings.toolPolicies,
        skillMcpServerIds: ctx.skillMcpServerIds,
        skillMcpToolFilter: ctx.skillMcpToolFilter,
        skillTools: ctx.skillTools,
        supportsFiles,
        supportsTools: capabilities.tools,
        task,
        tier: normalizeTierKey(tier),
        userId: ctx.userId,
      });

    if (enabledTools.length === 0) {
      return errorResponse("service_unavailable", {
        message:
          "Aucun outil n'est disponible pour cette tâche avec les réglages actuels.",
      });
    }

    const _families = [
      ...new Set(enabledTools.map((tool) => familyForCategory(tool.category))),
    ];

    const plan = activeRun?.plan ?? null;
    let run = activeRun;
    if (run) {
      activeRunPreviousStatus = run.status;
    } else {
      try {
        run = await createAgentRun({
          autonomy,
          budget,
          chatId: ctx.id,
          messageId,
          model: resolvedModel,
          parentRunId,
          plan,
          reasoningLevel,
          status: "running",
          tasksEnabled: isPlanMode || oneShotOptions?.tasks === true,
          toolPolicySnapshot: snapshot,
          userId: ctx.userId,
        });
        createdRunId = run.id;
      } catch (error) {
        const replay = messageId
          ? await getAgentRunByMessageId({ chatId: ctx.id, messageId })
          : null;
        if (replay)
          return Response.json(
            { code: "existing_run", runId: replay.id, status: replay.status },
            { status: 409 }
          );
        const conflict = await getActiveAgentRunByChatId({ chatId: ctx.id });
        if (conflict)
          return Response.json(
            { code: "active_run_conflict", runId: conflict.id },
            { status: 409 }
          );
        throw error;
      }
    }

    const executionOwner = randomUUID();
    if (
      !(await claimAgentRunExecution({ id: run.id, owner: executionOwner }))
    ) {
      console.warn(
        JSON.stringify({
          chatId: ctx.id,
          event: "agent_run_reservation_conflict",
          runId: run.id,
        })
      );
      return Response.json(
        { code: "run_execution_in_progress", runId: run.id },
        { status: 409 }
      );
    }
    claimedRunId = run.id;
    claimedExecutionOwner = executionOwner;
    if (body.message && messageId) {
      const alreadyStored = await getMessageById({ id: messageId }).catch(
        () => []
      );
      if (alreadyStored.length === 0) {
        await saveMessages({
          messages: [
            {
              attachments: [],
              chatId: ctx.id,
              createdAt: new Date(),
              id: messageId,
              parts: (body.message as ChatMessage).parts,
              role: "user",
            },
          ],
        });
      }
    }
    if (parentRunId) {
      console.info(
        JSON.stringify({
          chatId: ctx.id,
          event: "agent_run_resumed",
          parentRunId,
          runId: run.id,
        })
      );
    }

    if (activeRun) {
      await updateAgentRunStatus({
        executionOwner,
        id: activeRun.id,
        status: "running",
      });
      await applyIncomingApprovalDecisions({
        messages: ctx.uiMessages,
        runId: activeRun.id,
      });
    }

    const answeredUserInputs = activeRun
      ? await getAnsweredAgentUserInputsForRun({ runId: activeRun.id })
      : [];
    const injectedAnswers = injectUserInputAnswers({
      messages: ctx.modelMessages,
      requests: answeredUserInputs,
    });
    if (activeRun && injectedAnswers.length > 0) {
      await createAgentStep({
        index: activeRun.stepCount,
        runId: activeRun.id,
        status: "completed",
        summary: `${
          injectedAnswers.length
        } réponse${injectedAnswers.length > 1 ? "s" : ""} prise${
          injectedAnswers.length > 1 ? "s" : ""
        } en compte`,
        title: "Reprise après réponse",
        type: "message",
      }).catch(() => {});
    }

    const projectContext = await loadAgentProjectContext({
      modelId: resolvedModel,
      projectId: ctx.effectiveProjectId ?? null,
      userEmail: ctx.userEmail,
      userId: ctx.userId,
    });

    const oneShotInstructions = buildAgentOneShotInstructions(oneShotOptions, {
      planOnly: isPlanMode,
    });
    const planExecutionOverride =
      !isPlanMode && ctx.chat?.parentChatId
        ? buildPlanExecutionOverride(enabledTools.map((t) => t.id))
        : null;
    const chatContextSummaryBlock = await resolveCompactedContextSummary({
      chatId: ctx.id,
      chatModel: ctx.chatModel,
      contextWindow: capabilities.contextWindow ?? undefined,
      isPlanMode,
      sessionToken: ctx.sessionToken,
      truncateAfterMessageId: body.truncateAfterMessageId ?? null,
      userId: ctx.userId,
    });

    const agentContext = await buildAgentContext({
      assistantInstructions: ctx.agentInstructions,
      attachments,
      autonomy,
      chatInstructions:
        [
          isPlanMode ? PLAN_CLOUD_SYSTEM_PROMPT : null,
          planExecutionOverride,
          ctx.chatCustomInstructions,
          oneShotInstructions,
          chatContextSummaryBlock,
          resumeSummary,
        ]
          .filter(Boolean)
          .join("\n\n") || null,
      contextWindow: capabilities.contextWindow,
      memoryBlock:
        [memoryContext.userMemoryBlock, memoryContext.projectMemoryBlock]
          .filter(Boolean)
          .join("\n\n") || null,
      memoryWritable: memoryContext.memoryAllowAdd,
      messages:
        parentRunId && body.message
          ? await convertToModelMessages([body.message as ChatMessage])
          : ctx.modelMessages,
      plan,
      project: projectContext,
      reasoningLevel,
      reasoningSupported: capabilities.reasoning,
      sessionToken: ctx.sessionToken,
      skillInstructions:
        [ctx.skillInstructions, ...ctx.agentSkillInstructions]
          .filter(Boolean)
          .join("\n\n") || null,
      task,
      tools: describeTools(enabledTools),
      toolsSupported: capabilities.tools,
      userId: ctx.userId,
      userInstructions: ctx.userCustomEnabled
        ? ctx.userCustomInstructions
        : null,
    });

    const reasoningSink = createReasoningDetailsSink();
    const model = getLanguageModel(resolvedModel, {
      apiKey: ctx.userApiKey,
      fournisseur: resolvedEntry.fournisseur ?? null,
      reasoningSink,
      sessionToken: ctx.sessionToken,
      userId: ctx.userId,
    });

    const stream = createAgentStream({
      abortSignal: request.signal,
      agentId: ctx.effectiveAgentId,
      approvalRequiredToolIds,
      budget,
      chatId: ctx.id,
      checkpoint: activeRun?.checkpoint?.duration ?? null,
      context: agentContext,
      executionOwner,
      existingMessages: ctx.uiMessages,
      firstUserMessageForTitle: ctx.firstUserMessageForTitle,
      flags,
      isContinuation,
      mode: isPlanMode ? "plan" : "agent",
      model,
      modelId: resolvedModel,
      plan,
      projectId: ctx.effectiveProjectId ?? null,
      quotaReservation,
      reasoningEffort: reasoning.effort,
      reasoningLevel,
      reasoningSink,
      revision: activeRun?.revision ?? undefined,
      runId: run.id,
      sendReasoning: true,
      sessionToken: ctx.sessionToken,
      shouldRenameAfterFirst: ctx.shouldRenameAfterFirst,
      startedAt: Date.now(),
      startStepIndex: activeRun?.stepCount ?? 0,
      startToolCallCount: activeRun?.toolCallCount ?? 0,
      supportsToolChoice: resolvedEntry.capabilities.toolChoice,
      task,
      tasksEnabled:
        isPlanMode || activeRun?.tasksEnabled || oneShotOptions?.tasks === true,
      tier,
      tools: enabledTools,
      truncateAfterMessageId: body.truncateAfterMessageId ?? null,
      regenerateVariant: body.regenerateVariant ?? null,
      userEmail: ctx.userEmail,
      userId: ctx.userId,
    });

    quotaHandedOff = true;
    return createAgentStreamResponse({ chatId: ctx.id, stream });
  } catch (error) {
    if (!quotaHandedOff) {
      if (claimedRunId && claimedExecutionOwner) {
        if (createdRunId === claimedRunId) {
          await updateAgentRunStatus({
            completedAt: new Date(),
            error: "Le démarrage du run a échoué avant l'exécution.",
            executionOwner: claimedExecutionOwner,
            id: claimedRunId,
            onlyIfActive: true,
            status: "failed",
            stopReason: "startup_error",
          }).catch(() => {});
        } else if (activeRunPreviousStatus) {
          await updateAgentRunStatus({
            executionOwner: claimedExecutionOwner,
            id: claimedRunId,
            onlyIfActive: true,
            status: activeRunPreviousStatus,
          }).catch(() => {});
        }
        await releaseAgentRunExecution({
          id: claimedRunId,
          owner: claimedExecutionOwner,
        }).catch(() => {});
      }
      await quotaReservation?.release();
    }
    if (error instanceof ChatbotError) {
      return error.toResponse();
    }
    console.error("Erreur non gérée dans l'API Agent :", error);
    return errorResponse("internal_error", {
      message: MAI_SERVER_DIFFICULTIES_MESSAGE,
    });
  } finally {
    if (!quotaHandedOff) {
      await quotaReservation?.release();
    }
  }
}
