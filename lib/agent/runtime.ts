import "server-only";

import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  type LanguageModel,
  streamText,
  toUIMessageStream,
} from "ai";
import { generateTitleFromConversation } from "@/app/(chat)/actions";
import { recordAgentUsage } from "@/lib/agent/accounting";
import { remainingBudget } from "@/lib/agent/budget";
import type { AgentContextResult } from "@/lib/agent/context/build";
import {
  type AgentEventWriter,
  emitAgentPlan,
  emitAgentRun,
} from "@/lib/agent/events";
import {
  type AgentBusinessEvent,
  emitAgentBusinessEvent,
} from "@/lib/agent/events/business";
import type { AgentFlags } from "@/lib/agent/flags";
import {
  AGENT_FALLBACK_FINAL_RESPONSE,
  composeAgentInstructions,
} from "@/lib/agent/instructions";
import {
  type AgentRunClock,
  accumulatedActiveMs,
  closeActivity,
  type DurationCheckpoint,
  emptyDurationCheckpoint,
  openActivity,
  shouldStopAtSafePoint,
  systemClock,
} from "@/lib/agent/limits";
import { persistAgentRunMessages } from "@/lib/agent/persist";
import { applyPlanProgress } from "@/lib/agent/plan";
import {
  acknowledgeReorientations,
  takePendingReorientations,
} from "@/lib/agent/reorientation/service";
import {
  deriveSuggestedActions,
  validateDerivedActions,
} from "@/lib/agent/suggested-actions/derive";
import { repairAgentToolCallWithinBudget } from "@/lib/agent/tool-call-repair";
import {
  type AgentToolControllerState,
  createAgentToolController,
} from "@/lib/agent/tool-controller";
import { toProviderTools } from "@/lib/agent/tools/adapters/provider";
import type {
  AgentExecutionBudget,
  AgentPlan,
  AgentRunStatus,
  ReasoningLevel,
  RegisteredAgentTool,
} from "@/lib/agent/types";
import type { ReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import { createReasoningChunkWriter } from "@/lib/ai/reasoning-stream";
import { resolveReasoningProviderOptions } from "@/lib/ai/registry/reasoning";
import {
  formatStreamProviderError,
  MAI_SERVER_DIFFICULTIES_MESSAGE,
} from "@/lib/ai/server-error-message";
import {
  getStreamContext,
  isModelStreamActivity,
} from "@/lib/chat/stream-context";
import { saveAgentRunCheckpoint } from "@/lib/db/agent-foundation-queries";
import {
  bumpAgentRunCounters,
  createAgentStep,
  releaseAgentRunExecution,
  setAgentRunPlan,
  setAgentRunSuggestedActions,
  setAgentRunUsage,
  updateAgentRunStatus,
} from "@/lib/db/agent-queries";
import { expireAgentUserInputsForRun } from "@/lib/db/agent-user-input-queries";
import { updateChatTitleById } from "@/lib/db/queries";
import type { ChatMessage } from "@/lib/types";
import { generateUUID, getTextFromMessage } from "@/lib/utils";

// Runtime Agent : une boucle de tool calling standard, portée par les primitives
// du SDK AI — streamText multi-steps (stopWhen), sélection d'outils par étape
// (prepareStep), fin d'étape (onStepEnd), approbations persistées (needsApproval) et
// sources natives. Aucune orchestration propriétaire, aucune infrastructure
// distante : seulement des messages, des outils, du streaming et la base.

export type AgentStreamParams = {
  abortSignal?: AbortSignal;
  agentId?: string | null;
  approvalRequiredToolIds: string[];
  budget: AgentExecutionBudget;
  chatId: string;
  // Checkpoint persisté du run (reprise / ticks successifs) : la limite
  // produit s'appuie dessus, jamais sur un compteur local remis à zéro.
  checkpoint?: DurationCheckpoint | null;
  context: AgentContextResult;
  existingMessages: ChatMessage[];
  firstUserMessageForTitle: ChatMessage | null;
  flags: AgentFlags;
  isContinuation: boolean;
  model: LanguageModel;
  modelId: string;
  plan: AgentPlan | null;
  projectId: string | null;
  /** Réservation atomique du quota hebdomadaire (C-19). */
  quotaReservation?: {
    markCommitted: () => void;
    release: () => Promise<void>;
    reservedTokens: number;
  };
  // Niveau réellement transmis au fournisseur. `null` quand le sélecteur est
  // coupé ou que le modèle n'expose aucun niveau contrôlable : dans ce cas on
  // n'envoie rien et le fournisseur applique son propre défaut. À ne pas
  // confondre avec `reasoningLevel`, qui est l'intention enregistrée.
  reasoningEffort?: ReasoningLevel | null;
  /**
   * Collecteur des blocs `reasoning_details`, branché sur le flux par
   * lib/ai/providers.ts. Transmis par l'appelant plutôt que créé ici : un run
   * Agent émet plusieurs appels de génération et le détail doit être celui de
   * l'appel qui vient de finir, pas celui d'un module partagé.
   */
  reasoningSink?: ReasoningDetailsSink;
  reasoningLevel: ReasoningLevel;
  revision?: number;
  runId: string;
  executionOwner?: string;
  sessionToken: string;
  shouldRenameAfterFirst: boolean;
  // Transport des parts de raisonnement : activé uniquement quand le modèle
  // déclare la capacité (capabilities.reasoning). Le SDK ne fabrique jamais de
  // chain-of-thought : seuls les parts explicitement fournis par le provider
  // pour affichage transitent — le même protocole que le Chat.
  sendReasoning: boolean;
  // Le catalogue déclare-t-il `tool_choice` ? Sinon la synthèse retire les
  // outils (`activeTools: []`) au lieu d'envoyer un paramètre ignoré.
  supportsToolChoice: boolean;
  // Indice de départ des étapes : sur une reprise (réponse, approbation), les
  // nouvelles étapes s'ajoutent à la suite au lieu de repartir de 0.
  startStepIndex?: number;
  // Nombre d'appels d'outils déjà consommés par les invocations précédentes du
  // même run : sans cette baseline, le budget d'outils repartait de zéro à
  // chaque reprise (approbation, réponse utilisateur, continuation).
  startToolCallCount?: number;
  startedAt: number;
  // L'utilisateur a activé l'option « Tâches » sur ce run. Le plan reste
  // injecté dans le prompt dans tous les cas (il cadre les tâches longues),
  // mais il n'est diffusé au client — donc affiché — que si ce drapeau est vrai.
  tasksEnabled: boolean;
  task: string;
  tier?: string;
  tools: RegisteredAgentTool[];
  truncateAfterMessageId?: string | null;
  userEmail: string;
  userId: string;
};

// Réexporté depuis le contrat d'instructions partagé : les tests et les
// appelants historiques continuent d'utiliser l'API publique du runtime.
export {
  AGENT_FALLBACK_FINAL_RESPONSE,
  AGENT_FINAL_RESPONSE_INSTRUCTION,
  composeAgentInstructions,
} from "@/lib/agent/instructions";

/**
 * Une étape de tool calling doit toujours pouvoir être suivie d'une étape de
 * synthèse. Le seuil est calculé sur le nombre total d'étapes déjà exécutées,
 * afin de réserver la dernière place du budget à cette réponse.
 */
export function shouldForceAgentFinalResponse(params: {
  elapsedMs: number;
  maxDurationMs: number;
  maxSteps: number;
  maxToolCalls: number;
  stepCount: number;
  toolCallCount: number;
  productLimitReached: boolean;
}): boolean {
  if (
    params.productLimitReached ||
    params.elapsedMs >= params.maxDurationMs ||
    params.toolCallCount >= params.maxToolCalls
  ) {
    return true;
  }
  return params.stepCount >= Math.max(0, params.maxSteps - 1);
}

/**
 * Dernière étape : une réponse texte, sans nouvel appel d'outil.
 *
 * Un modèle qui déclare `tool_choice` reçoit `none` et garde la liste des
 * outils. Les autres (Flint, par exemple) ne comprennent pas ce paramètre :
 * retirer les outils fait omettre `tools` et `tool_choice` par le SDK.
 */
export function agentFinalStepToolControl(
  supportsToolChoice: boolean
): { activeTools: [] } | { toolChoice: "none" } {
  if (supportsToolChoice) {
    return { toolChoice: "none" };
  }
  return { activeTools: [] };
}

export function createAgentStream(params: AgentStreamParams) {
  let titleAlreadyGenerated = false;
  let completedOutcomeStatus: AgentRunStatus = "running";
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const state: AgentToolControllerState = {
        approvalRequiredToolIds: params.approvalRequiredToolIds,
        lastErrorCategory: null,
        producedArtifact: false,
        sources: [],
        stepIndex: params.startStepIndex ?? 0,
        toolCallCount: params.startToolCallCount ?? 0,
        waitingForApproval: false,
        waitingForUser: false,
      };
      let plan = params.plan;
      let aborted = false;
      let failure: string | null = null;
      let lastStepHadText = false;
      let lastStepHadToolCalls = false;
      let accountingStarted = false;
      let productLimitReached = false;
      // Horloge injectable + checkpoint persisté : la limite produit s'appuie
      // sur le temps d'ACTIVITÉ cumulé du run, à travers toutes ses invocations.
      const clock: AgentRunClock = systemClock();
      let revision = params.revision ?? 0;
      let duration = openActivity(
        params.checkpoint ?? emptyDurationCheckpoint(),
        clock
      );
      let usageTotals: {
        inputTokens?: number;
        outputTokens?: number;
        reasoningTokens?: number;
        totalTokens?: number;
      } = {};
      // Réorientations appliquées aux points sûrs : réinjectées au modèle via
      // le contexte du prochain appel (message système de fin).
      const pendingReorientations: string[] = [];
      const pendingReorientationIds: string[] = [];
      // Nombre de réorientations déjà transmises au modèle : évite de les

      // réinjecter à chaque étape tout en garantissant qu'elles le sont AVANT
      // l'appel suivant.
      let injectedReorientations = 0;
      // La réflexion est réinjectée dans le flux UI, au même titre que Chat et
      // Le collecteur est branché sur le provider par la route.
      const reasoningWriter = params.reasoningSink
        ? createReasoningChunkWriter(writer, `reasoning-${generateId()}`, {
            onBeforeFirstPush: () => writer.write({ type: "start" }),
          })
        : null;
      if (params.reasoningSink) {
        params.reasoningSink.onDelta = (text) => reasoningWriter?.push(text);
      }

      // Persistance du checkpoint (révision optimiste). Un échec n'interrompt
      // jamais le run : au pire, la limite est réévaluée depuis le dernier
      // checkpoint connu.
      const persistCheckpoint = async () => {
        const saved = await saveAgentRunCheckpoint({
          checkpoint: {
            duration,
            instructionsPending: 0,
            lastStepIndex: state.stepIndex,
            toolSelectionSignature: null,
          },
          executionOwner: params.executionOwner,
          expectedRevision: revision,
          id: params.runId,
        }).catch(() => false);

        if (saved) {
          revision += 1;
        } else {
          console.warn(
            JSON.stringify({
              event: "agent_checkpoint_conflict",
              revision,
              runId: params.runId,
              stepCount: state.stepIndex,
              toolCallCount: state.toolCallCount,
            })
          );
        }
        return saved;
      };

      const emitBusiness = (event: AgentBusinessEvent) => {
        emitAgentBusinessEvent(event);
      };

      const emitRun = (
        status: AgentRunStatus,
        extra: {
          durationMs?: number;
          error?: string;
          inputTokens?: number;
          outputTokens?: number;
          reasoningTokens?: number;
          stepCount?: number;
          toolCallCount?: number;
          totalTokens?: number;
        } = {}
      ) => {
        emitAgentRun(writer, {
          // Le niveau transmis, et la préférence qu'il peut différer de.
          effectiveReasoningLevel: params.reasoningEffort ?? undefined,
          model: params.modelId,
          reasoningLevel: params.reasoningLevel,
          runId: params.runId,
          status,
          stepCount: extra.stepCount ?? state.stepIndex,
          tasksEnabled: params.tasksEnabled,
          toolCallCount: extra.toolCallCount ?? state.toolCallCount,
          ...(extra.durationMs === undefined
            ? {}
            : { durationMs: extra.durationMs }),
          ...(extra.error === undefined ? {} : { error: extra.error }),
          ...(extra.inputTokens === undefined
            ? {}
            : { inputTokens: extra.inputTokens }),
          ...(extra.outputTokens === undefined
            ? {}
            : { outputTokens: extra.outputTokens }),
          ...(extra.reasoningTokens === undefined
            ? {}
            : { reasoningTokens: extra.reasoningTokens }),
          ...(extra.totalTokens === undefined
            ? {}
            : { totalTokens: extra.totalTokens }),
        });
      };

      emitRun("running");
      if (plan && params.tasksEnabled) {
        emitAgentPlan(writer, plan);
      }
      // Un run n'est annoncé qu'une fois : une reprise (approbation, question)
      // avance le MÊME run et ne redéclenche pas l'événement de démarrage.
      if (!params.isContinuation) {
        emitBusiness({
          chatId: params.chatId,
          model: params.modelId,
          runId: params.runId,
          type: "run_started",
        });
      }
      await persistCheckpoint();

      const budgetSnapshot = () =>
        remainingBudget({
          budget: params.budget,
          now: clock.now(),
          startedAt: params.startedAt,
          stepCount: state.stepIndex,
          toolCallCount: state.toolCallCount,
        });

      const controller = createAgentToolController({
        approvalRequiredToolIds: params.approvalRequiredToolIds,
        base: {
          agentId: params.agentId,
          chatId: params.chatId,
          projectId: params.projectId,
          sessionToken: params.sessionToken,
          signal: params.abortSignal,
          tier: params.tier,
          userEmail: params.userEmail,
          userId: params.userId,
        },
        executionOwner: params.executionOwner,
        getRemainingMs: () => budgetSnapshot().remainingMs,
        maxToolAttempts: Math.max(1, params.budget.maxRetries + 1),
        onPlanProgress: ({ status, title }) => {
          if (!plan) {
            return;
          }
          plan = applyPlanProgress({ plan: plan as AgentPlan, status, title });
          // La progression est toujours persistée ; elle n'est diffusée que si
          // l'utilisateur a demandé la liste de tâches.
          if (params.tasksEnabled) {
            emitAgentPlan(writer, plan);
          }
          setAgentRunPlan({
            executionOwner: params.executionOwner,
            id: params.runId,
            plan,
          }).catch(() => {});
        },
        onPlanReplaced: (nextPlan) => {
          plan = nextPlan;
        },
        runId: params.runId,
        state,
        writer,
      });

      // L'approbation est une décision serveur persistée : elle est branchée
      // par outil via `needsApproval` dans l'adaptateur, jamais par un secret
      // d'approbation côté SDK (qui ne survivrait pas à un refresh).
      const tools = toProviderTools({
        approvalRequiredToolIds: params.approvalRequiredToolIds,
        controller,
        tools: params.tools,
      });
      // `providerOptions.reasoningEffort` est validé par le provider contre un
      // enum qui contient exactement les sept niveaux OpenRouter. Le niveau a
      // déjà été recalé sur le modèle en amont (route.ts) : ici on ne fait que
      // transmettre, ou rien du tout si le modèle n'en accepte aucun.
      const providerOptions = params.reasoningEffort
        ? resolveReasoningProviderOptions(params.reasoningEffort)
        : undefined;

      // Interruption réelle : une réorientation « arrête-toi » doit couper la
      // génération en cours, pas seulement changer un état local. Le
      // contrôleur interne est chaîné au signal de la requête HTTP.
      const internalController = new AbortController();
      if (params.abortSignal) {
        if (params.abortSignal.aborted) {
          internalController.abort();
        } else {
          params.abortSignal.addEventListener(
            "abort",
            () => internalController.abort(),
            { once: true }
          );
        }
      }
      // Baselines CUMULÉES : valeur persistée à l'entrée de cette invocation.
      const stepBaseline = state.stepIndex;
      const toolCallBaseline = state.toolCallCount;

      const result = streamText({
        abortSignal: internalController.signal,
        activeTools: params.tools.map((tool) => tool.id),
        instructions: composeAgentInstructions(
          params.context.instructions,
          pendingReorientations
        ),
        maxRetries: params.budget.maxRetries,
        messages: params.context.messages,
        model: params.model,
        onAbort: async () => {
          aborted = true;
          reasoningWriter?.finish();
        },
        onChunk({ chunk }) {
          if (isModelStreamActivity(chunk) && !accountingStarted) {
            accountingStarted = true;
          }
        },
        onError: async ({ error }) => {
          reasoningWriter?.finish();
          await params.quotaReservation?.release().catch(() => undefined);
          console.error("Erreur du modèle en mode Agent :", error);
          const userError = formatStreamProviderError(error);
          failure = userError;
          emitRun("failed", { error: userError });
        },
        onFinish: async ({ usage }) => {
          reasoningWriter?.finish();
          const totals = await recordAgentUsage({
            chatId: params.chatId,
            idempotencyKey: `agent:${params.runId}:${params.revision ?? 0}`,
            model: params.modelId,
            onReleaseReservation: params.quotaReservation?.release,
            onReservationSettled: params.quotaReservation?.markCommitted,
            projectId: params.projectId,
            reservedTokens: params.quotaReservation?.reservedTokens,
            sessionToken: params.sessionToken,
            usage: usage as {
              inputTokens?: number;
              outputTokens?: number;
              totalTokens?: number;
            },
            userEmail: params.userEmail,
            userId: params.userId,
          });
          if (totals.totalTokens > 0) {
            writer.write({
              data: {
                reasoningTokens: totals.reasoningTokens,
                tokens: totals.totalTokens,
                total: totals.totalTokens,
              },
              transient: true,
              type: "data-usage",
            });
          }
          usageTotals = {
            inputTokens: totals.inputTokens,
            outputTokens: totals.outputTokens,
            reasoningTokens: totals.reasoningTokens,
            totalTokens: totals.totalTokens,
          };
          await setAgentRunUsage({
            executionOwner: params.executionOwner,
            id: params.runId,
            usage: {
              durationMs: Date.now() - params.startedAt,
              inputTokens: totals.inputTokens,
              outputTokens: totals.outputTokens,
              // Détail brut renvoyé par le fournisseur : le provider AI SDK
              // l'ignore, il est donc capté par le tee SSE (providers.ts).
              reasoningDetails: params.reasoningSink?.details ?? [],
              reasoningTokens: totals.reasoningTokens,
              totalTokens: totals.totalTokens,
            },
          }).catch(() => {});
        },
        onStepEnd: async (step) => {
          const stepToolCalls = step.toolCalls?.length ?? 0;
          // Télémétrie ET budget : le nombre RÉEL d'appels d'outils est
          // persisté à chaque étape (l'ancien `toolCallDelta: 0` sous-comptait
          // systématiquement) ; la valeur relue au prochain démarrage sert de
          // baseline cumulée.
          await bumpAgentRunCounters({
            executionOwner: params.executionOwner,
            id: params.runId,
            stepDelta: 1,
            toolCallDelta: stepToolCalls,
          }).catch(() => {});

          state.toolCallCount += stepToolCalls;
          // Fin d'étape = point sûr : la tranche d'activité est refermée puis
          // persistée (un crash ne perd donc pas le temps déjà consommé), et
          // une nouvelle tranche est ouverte pour la suite.
          duration = closeActivity(duration, clock);
          await persistCheckpoint();
          duration = openActivity(duration, clock);
          // Réorientations en attente : appliquées UNIQUEMENT à ce point sûr
          // (jamais au milieu d'un appel d'outil). Les instructions sont
          // ordonnées (seq), marquées appliquées côté base, et le texte est
          // réinjecté comme message système du contexte au prochain appel —
          // le flux streaming reste un reflet, jamais la source d'état.
          try {
            const reorientation = await takePendingReorientations({
              appliedStepIndex: state.stepIndex,
              runId: params.runId,
            });
            if (reorientation) {
              pendingReorientations.push(
                ...reorientation.instructions.map(
                  (instruction) => instruction.text
                )
              );
              pendingReorientationIds.push(
                ...reorientation.instructions.map(
                  (instruction) => instruction.id
                )
              );
              if (reorientation.stopRequested) {
                // Interruption effective : le flux en cours est coupé, les
                // étapes suivantes ne partent pas.
                aborted = true;
                internalController.abort();
              }
            }
          } catch {
            // Une réorientation jamais appliquée reste « pending » en base :
            // elle sera retentée au point sûr suivant, sans perte.
          }
          const text = (step.text ?? "").trim();
          lastStepHadText = text.length > 0;
          lastStepHadToolCalls = stepToolCalls > 0;
          if (text) {
            emitRun("running");
          }
        },
        prepareStep: async ({ steps }) => {
          if (state.waitingForUser || state.waitingForApproval) {
            return agentFinalStepToolControl(params.supportsToolChoice);
          }
          const elapsed = clock.now() - params.startedAt;
          // Comptage CUMULÉ à travers les reprises : baseline persistée +
          // étapes de l'invocation en cours. L'ancien calcul ne comptait que
          // `steps` (par invocation), si bien qu'une longue tâche reprise
          // plusieurs fois n'atteignait jamais son plafond.
          const toolCalls =
            toolCallBaseline +
            steps.reduce(
              (total, step) => total + (step.toolCalls?.length ?? 0),
              0
            );
          // Budget de tokens de l'invocation : chaque étape expose son usage.
          // Le cumul est vérifié au même point sûr que la durée, sinon un run
          // très bavard restait sans aucune borne budgétaire.
          const tokensUsed = steps.reduce(
            (total, step) =>
              total +
              ((step.usage as { totalTokens?: number } | undefined)
                ?.totalTokens ?? 0),
            0
          );
          const stop = shouldStopAtSafePoint({
            checkpoint: duration,
            clock,
            productLimitMs: params.budget.productLimitMs ?? null,
            tokenLimit: params.budget.maxRunTokens ?? null,
            tokensUsed,
          });
          if (stop.stop) {
            productLimitReached = true;
          }

          const stepCount = stepBaseline + steps.length;
          const maxSteps = Math.max(1, params.budget.maxSteps);
          const forceFinalResponse = shouldForceAgentFinalResponse({
            elapsedMs: elapsed,
            maxDurationMs: params.budget.maxDurationMs,
            maxSteps,
            maxToolCalls: params.budget.maxToolCalls,
            productLimitReached,
            stepCount,
            toolCallCount: toolCalls,
          });
          const patch: {
            activeTools?: [];
            instructions?: string;
            toolChoice?: "none";
          } = {};
          // Les réorientations lues au dernier point sûr sont injectées ICI,
          // avant la construction de l'étape suivante. Les lire seulement en
          // fin d'étape (onStepEnd) les rendait inopérantes : les instructions
          // de l'appel suivant étaient déjà figées.
          const hasNewReorientations =
            pendingReorientations.length > injectedReorientations;
          if (hasNewReorientations) {
            await acknowledgeReorientations({
              appliedStepIndex: state.stepIndex,
              ids: pendingReorientationIds.slice(injectedReorientations),
              runId: params.runId,
            });
            injectedReorientations = pendingReorientations.length;
          }

          // La dernière place du budget est réservée à une synthèse textuelle.
          // Les instructions de finalisation sont composées avec les
          // réorientations pour que les deux contrats utilisent le même chemin.
          //
          // `planExecution` referredit le plan à chaque étape tant qu'aucune
          // tâche n'est terminée : sans lui, l'appel à `tasks` suffisait à faire
          // annoncer un plan puis s'arrêter dessus.
          const planExecution =
            !forceFinalResponse &&
            plan !== null &&
            plan.items.some((item) => item.status === "pending");
          if (hasNewReorientations || forceFinalResponse || planExecution) {
            patch.instructions = composeAgentInstructions(
              params.context.instructions,
              pendingReorientations,
              forceFinalResponse,
              planExecution
            );
          }
          if (forceFinalResponse) {
            Object.assign(
              patch,
              agentFinalStepToolControl(params.supportsToolChoice)
            );
          }

          return Object.keys(patch).length > 0 ? patch : undefined;
        },
        ...(providerOptions ? { providerOptions } : {}),
        repairToolCall: (options) =>
          repairAgentToolCallWithinBudget({
            budgetExhausted: budgetSnapshot().exhausted,
            error: options.error,
            toolCall: options.toolCall,
          }),
        stopWhen: ({ steps }) => {
          if (state.waitingForUser || state.waitingForApproval) {
            return true;
          }

          const stepCount = stepBaseline + steps.length;
          const maxSteps = Math.max(1, params.budget.maxSteps);
          const lastStepHasToolCalls =
            (steps.at(-1)?.toolCalls?.length ?? 0) > 0;
          const tokensUsed = steps.reduce(
            (total, step) =>
              total +
              ((step.usage as { totalTokens?: number } | undefined)
                ?.totalTokens ?? 0),
            0
          );
          const hardLimitReached =
            clock.now() - params.startedAt >= params.budget.maxDurationMs ||
            shouldStopAtSafePoint({
              checkpoint: duration,
              clock,
              productLimitMs: params.budget.productLimitMs ?? null,
              tokenLimit: params.budget.maxRunTokens ?? null,
              tokensUsed,
            }).stop;

          // Une étape contenant des outils est suivie d'une étape de synthèse,
          // même si elle vient d'atteindre le plafond. Le hard stop intervient
          // seulement après cette tentative, pour ne jamais terminer sur un
          // ToolCall sans réponse conversationnelle.
          if (stepCount > maxSteps) {
            return true;
          }
          if (
            (stepCount >= maxSteps || hardLimitReached) &&
            !lastStepHasToolCalls
          ) {
            return true;
          }
          return false;
        },
        tools,
      });

      writer.merge(
        toUIMessageStream({
          onError: (error) => {
            const userError = formatStreamProviderError(error);
            failure = userError;
            emitRun("failed", { error: userError });
            return userError;
          },
          // Protocole aligné sur le Chat : les parts de raisonnement fournis
          // par le provider (jamais fabriqués) transitent quand le modèle les
          // déclare. Sans part, l'UI n'affiche aucun panneau vide : le rendu
          // partagé (components/chat/message.tsx) ne rend que du texte
          // reasoning non vide. Les actions, outils, progression et résultats
          // restent le cœur visible d'Agent.
          sendReasoning: params.sendReasoning,
          stream: result.stream,
        })
      );

      try {
        await result.finishReason;
      } catch {
        // L'erreur a déjà été captée par onError ; on poursuit la finalisation.
      }

      // Un provider peut renvoyer une étape vide même quand les outils ont été
      // retirés ou que toolChoice vaut "none". On ne laisse jamais un run
      // terminé silencieusement sans texte conversationnel : les erreurs
      // réseau réelles restent des erreurs, mais une réponse vide reçoit un
      // fallback persistable.
      if (
        !state.waitingForApproval &&
        !state.waitingForUser &&
        !aborted &&
        !failure &&
        (!lastStepHadText || lastStepHadToolCalls)
      ) {
        const fallbackId = generateId();
        writer.write({ id: fallbackId, type: "text-start" });
        writer.write({
          delta: AGENT_FALLBACK_FINAL_RESPONSE,
          id: fallbackId,
          type: "text-delta",
        });
        writer.write({ id: fallbackId, type: "text-end" });
        lastStepHadText = true;
        lastStepHadToolCalls = false;
      }

      // Une suspension n'est ni un échec ni une fin : le run reste actif et
      // reprendra sur la décision ou la réponse enregistrée.
      const finalStatus: AgentRunStatus = state.waitingForApproval
        ? "waiting_for_approval"
        : state.waitingForUser
          ? "waiting_for_user"
          : aborted
            ? params.abortSignal?.reason === "scheduler_deadline"
              ? "timed_out"
              : "cancelled"
            : failure
              ? state.lastErrorCategory === "timeout"
                ? "timed_out"
                : "failed"
              : productLimitReached
                ? "timed_out"
                : "completed";
      completedOutcomeStatus = finalStatus;

      if (finalStatus === "completed") {
        try {
          await createAgentStep({
            index: state.stepIndex,
            runId: params.runId,
            status: "completed",
            title: "Réponse finale",
            type: "message",
          });
          state.stepIndex += 1;
        } catch {
          // Un échec de persistance du step final ne doit pas invalider le run.
        }
      }

      // Le run se termine toujours sur un point sûr : la tranche d'activité est
      // refermée et le checkpoint final persisté avant l'écriture du statut.
      duration = closeActivity(duration, clock);
      await persistCheckpoint();
      const runActiveMs = accumulatedActiveMs(duration, clock);

      if (
        finalStatus !== "waiting_for_user" &&
        finalStatus !== "waiting_for_approval"
      ) {
        await expireAgentUserInputsForRun({ runId: params.runId }).catch(
          () => null
        );
      }

      await updateAgentRunStatus({
        executionOwner: params.executionOwner,
        ...(finalStatus === "waiting_for_user" ||
        finalStatus === "waiting_for_approval"
          ? {}
          : { completedAt: new Date() }),
        error:
          failure ??
          (finalStatus === "timed_out" && productLimitReached
            ? "Limite de durée du forfait atteinte : le travail réalisé est conservé."
            : null),
        id: params.runId,
        onlyIfActive: true,
        status: finalStatus,
        stopReason:
          finalStatus === "timed_out"
            ? params.abortSignal?.reason === "scheduler_deadline"
              ? "scheduler_deadline"
              : "duration_limit"
            : finalStatus === "cancelled"
              ? "interrupted"
              : finalStatus === "failed"
                ? "execution_error"
                : null,
      }).catch(() => {});
      if (finalStatus === "timed_out") {
        console.warn(
          JSON.stringify({
            event: "agent_run_timed_out",
            runId: params.runId,
            stepCount: state.stepIndex,
            toolCallCount: state.toolCallCount,
          })
        );
      }
      if (productLimitReached) {
        emitBusiness({
          limitKind: "tier",
          runId: params.runId,
          type: "duration_limit_reached",
        });
      }
      // `waiting_for_user` est déjà émis par le contrôleur au moment où l'outil
      // le déclare (une seule fois) : ne pas le dupliquer ici.
      const failureForEvent = failure as string | null;
      emitBusiness({
        chatId: params.chatId,
        ...(failureForEvent ? { error: failureForEvent.slice(0, 200) } : {}),
        runId: params.runId,
        status: finalStatus,
        type: "run_finished",
      });
      // Durée d'activité cumulée (pas la latence entre invocations) : c'est la
      // valeur qui décide du filtre « run long » des notifications.

      // SuggestedActions : dérivées côté serveur à partir de ce qui s'est
      // réellement passé (outils activés, livrable, projet), validées par le
      // registre puis persistées. Le client n'affiche que des actions du
      // registre et les exécute via la route dédiée — jamais localement.
      try {
        const hasArtifact = state.producedArtifact;
        const derived = deriveSuggestedActions({
          enabledToolCategories: [
            ...new Set(params.tools.map((tool) => tool.category)),
          ],
          hasArtifact:
            hasArtifact ||
            state.sources.some((source) => source.kind === "web"),
          projectId: params.projectId,
          taskTitle: params.task,
        });
        const validated = validateDerivedActions({
          actions: derived,
          enabledToolCategories: [
            ...new Set(params.tools.map((tool) => tool.category)),
          ],
        });
        if (validated.length > 0) {
          const displayActions = validated.map((candidate) => ({
            id: candidate.id,
            label: candidate.action.label,
            payload: (candidate.action.payload ?? {}) as Record<
              string,
              unknown
            >,
          }));
          await setAgentRunSuggestedActions({
            actions: displayActions,
            executionOwner: params.executionOwner,
            id: params.runId,
          }).catch(() => {});
        }
      } catch {
        // Les actions suggérées sont un confort : un échec ne touche jamais
        // au run lui-même.
      }

      if (
        params.shouldRenameAfterFirst &&
        params.firstUserMessageForTitle &&
        !aborted &&
        !failure
      ) {
        try {
          const assistantText = (
            (await Promise.resolve(result.text).catch(() => "")) || ""
          )
            .slice(0, 500)
            .trim();
          const userText = getTextFromMessage(params.firstUserMessageForTitle);
          const generatedTitle = await generateTitleFromConversation({
            assistantText,
            modelId: params.modelId,
            sessionToken: params.sessionToken,
            userId: params.userId,
            userText,
          });
          if (generatedTitle && generatedTitle !== "Nouvelle discussion") {
            await updateChatTitleById({
              chatId: params.chatId,
              title: generatedTitle,
            });
            writer.write({
              data: generatedTitle,
              type: "data-chat-title",
            });
            titleAlreadyGenerated = true;
          }
        } catch (titleError) {
          console.error("Erreur renommage conversation Agent :", titleError);
        }
      }

      // Synthèse d'observabilité en fin de run : le client affiche durée,
      // tokens et erreur éventuelle sans jamais lire les traces techniques.
      // Lecture via fermeture : `failure` n'est assigné que dans le rappel
      // onError (asynchrone), donc le flux de contrôle ne le suit pas — la
      // fonction restitue le type déclaré plutôt que le narrowing local.
      const currentFailure = (): string | null => failure;
      const failureText = currentFailure();
      emitRun(finalStatus, {
        ...(failureText ? { error: failureText.slice(0, 200) } : {}),
        durationMs: runActiveMs,
        ...usageTotals,
      });
    },

    generateId: generateUUID,
    onEnd: async ({ messages: finishedMessages }) => {
      try {
        await persistAgentRunMessages({
          chatId: params.chatId,
          executionOwner: params.executionOwner,
          existingMessages: params.existingMessages,
          finishedMessages: finishedMessages as ChatMessage[],
          firstUserMessageForTitle: params.firstUserMessageForTitle,
          isContinuation: params.isContinuation,
          modelId: params.modelId,
          outcomeStatus: completedOutcomeStatus,
          runId: params.runId,
          sessionToken: params.sessionToken,
          shouldRenameAfterFirst: params.shouldRenameAfterFirst,
          titleAlreadyGenerated,
          truncateAfterMessageId: params.truncateAfterMessageId ?? null,
          userId: params.userId,
        });
      } catch (error) {
        console.error("Erreur persistance conversation Agent :", error);
      } finally {
        if (params.executionOwner) {
          await releaseAgentRunExecution({
            id: params.runId,
            owner: params.executionOwner,
          }).catch(() => {});
        }
      }
    },
    onError: (error) => {
      if (params.executionOwner) {
        releaseAgentRunExecution({
          id: params.runId,
          owner: params.executionOwner,
        }).catch(() => {});
      }
      console.error("Erreur de streaming Agent :", error);
      return MAI_SERVER_DIFFICULTIES_MESSAGE;
    },
    originalMessages: params.isContinuation
      ? params.existingMessages
      : undefined,
  });
}

// Même mécanisme de reprise que le Chat (streams resumables Redis) : après un
// refresh, l'utilisateur retrouve le run là où il en était.
export function createAgentStreamResponse(params: {
  chatId: string;
  stream: ReturnType<typeof createUIMessageStream>;
}): Response {
  return createUIMessageStreamResponse({
    async consumeSseStream({ stream: sseStream }) {
      if (!process.env.REDIS_URL) {
        return;
      }
      try {
        const streamContext = await getStreamContext();
        if (streamContext) {
          const streamId = generateId();
          const { createStreamId } = await import("@/lib/db/queries");
          await createStreamId({ chatId: params.chatId, streamId });
          await streamContext.createNewResumableStream(
            streamId,
            () => sseStream
          );
        }
      } catch {
        // Non critique : la reprise est un confort, pas une condition du run.
      }
    },
    stream: params.stream,
  });
}

export type { AgentEventWriter };
