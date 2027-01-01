"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useAgentStream } from "@/components/agent/agent-stream-provider";
import { useDataStream } from "@/components/chat/data-stream-provider";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { refreshSettingsForce } from "@/hooks/use-settings";
import type {
  AgentStepRecord,
  AgentToolActivity,
  ToolCategory,
  ToolExecutionRecord,
} from "@/lib/agent/types";
import type { ReasoningLevel } from "@/lib/ai/registry/reasoning";
import { formatUserFacingAiError } from "@/lib/ai/server-error-message";
import {
  clearInFlightChat,
  markInFlightChat,
  useIsInFlightChat,
} from "@/lib/chat/in-flight";
import {
  deriveInitialChatTitle,
  upsertChatInHistoryCache,
} from "@/lib/chat/optimistic-history";
import { apiEndpoints, apiUrl } from "@/lib/client/api-endpoints";
import type { Attachment, ChatMessage } from "@/lib/types";
import { fetchWithErrorHandlers, generateUUID } from "@/lib/utils";

// Conduite de l'expérience Agent côté client. Le hook ne décide de rien : il
// compose la requête (modèle, projet, réflexion, autonomie, familles d'outils)
// et laisse chaque garde au serveur. Il relaie les data parts à
// AgentStreamProvider et n'est jamais la source de vérité de l'exécution.
export type AgentToolMode = "auto" | "all" | "categories";

export type AgentRequestOptions = {
  /**
   * Persona sélectionnée (assistant). `null` = style par défaut.
   *
   * Le serveur l'accepte depuis le début (`agentRequestBodySchema.assistantId`)
   * et l'ajoute au prompt système APRÈS le socle Agent, sans jamais le
   * remplacer. Le client ne l'envoyait pas : une persona était donc
   * silencieusement ignorée en mode Agent.
   */
  assistantId: string | null;
  audioEnabled: boolean;
  enabledCategories: ToolCategory[] | null;
  forceWeb: boolean;
  imageEnabled: boolean;
  memoryEnabled: boolean;
  mcpServerIds: string[];
  projectId: string | null;
  /**
   * Choix explicite de l'utilisateur pour cette session. `null` = aucun choix :
   * la clé est alors omise du corps de la requête et le serveur replie sur le
   * niveau enregistré dans les paramètres du compte. Coder une valeur en dur ici
   * rendrait ce repli mort — l'interface imposerait « medium » à un compte qui a
   * choisi autre chose.
   */
  reasoningLevel: ReasoningLevel | null;
  skillId: string | null;
  skillParams: Record<string, string> | null;
  tasksEnabled: boolean;
  toolMode: AgentToolMode;
};

export type AgentRunHistoryPayload = {
  executions?: ToolExecutionRecord[];
  mode?: string;
  runs?: { id: string; status: string }[];
  steps?: AgentStepRecord[];
  suggestedActions?: Record<
    string,
    { id: string; label: string; payload: Record<string, unknown> }[]
  >;
};

// Une partie de message déclenche la reprise si l'utilisateur a accordé une
// approbation, ou s'il a répondu à une question (marqueur posé par la carte
// après validation serveur). Aucune autre sortie d'outil ne déclenche.
function isResumeTriggerPart(part: unknown): boolean {
  if (!part || typeof part !== "object") {
    return false;
  }
  const candidate = part as {
    approval?: { approved?: boolean };
    output?: { answered?: boolean };
    state?: string;
  };
  const output = candidate.output;
  const answered =
    output !== null && typeof output === "object"
      ? (output as { answered?: boolean }).answered
      : undefined;
  if (candidate.state === "approval-responded") {
    return typeof candidate.approval?.approved === "boolean";
  }
  return candidate.state === "output-available" && answered === true;
}

export type SubmitUserInputResult =
  { message?: string; ok: true } | { message: string; ok: false };

// Partie de message Agent telle que produite par le transport : sert
// uniquement à marquer localement une réponse déjà validée par le serveur.
type AgentMessagePart = NonNullable<ChatMessage["parts"]>[number];

const EMPTY_OPTIONS: AgentRequestOptions = {
  assistantId: null,
  audioEnabled: false,
  enabledCategories: null,
  forceWeb: false,
  imageEnabled: false,
  mcpServerIds: [],
  memoryEnabled: false,
  projectId: null,
  // Aucun choix par défaut : la valeur vient des paramètres du compte, lus par
  // l'interface et appliqués par le serveur quand la clé est absente.
  reasoningLevel: null,
  skillId: null,
  skillParams: null,
  tasksEnabled: false,
  toolMode: "auto",
};

// Clés one-shot du menu « + » : remises à zéro après chaque envoi, comme les
// outils one-shot du Chat. Les réglages persistants (autonomie, réflexion,
// familles d'outils, projet) ne sont pas touchés.
const ONE_SHOT_OPTION_KEYS: readonly (keyof AgentRequestOptions)[] = [
  "audioEnabled",
  "forceWeb",
  "imageEnabled",
  "memoryEnabled",
  "tasksEnabled",
] as const;

function clearOneShotOptions(
  options: AgentRequestOptions,
  mode: "agent" | "plan"
): AgentRequestOptions {
  const next = { ...options };
  for (const key of ONE_SHOT_OPTION_KEYS) {
    if (typeof next[key] === "boolean") {
      (next as Record<string, unknown>)[key] = false;
    }
  }
  if (mode === "plan") {
    next.tasksEnabled = true;
  }
  next.mcpServerIds = [];
  next.skillId = null;
  next.skillParams = null;
  return next;
}

function toToolActivity(execution: ToolExecutionRecord): AgentToolActivity {
  return {
    category: execution.category,
    label: execution.toolId,
    runId: execution.runId,
    status:
      execution.status === "failed"
        ? "failed"
        : execution.status === "completed"
          ? "completed"
          : "running",
    stepId: execution.stepId ?? execution.id,
    toolId: execution.toolId,
  };
}

// Charge utile de /api/messages, réduite à ce dont l'Agent a besoin.
type AgentChatPayload = {
  chatId?: string;
  messages?: ChatMessage[];
  /**
   * La conversation n'existe pas encore en base. Cas normal et non errno entre
   * le pushState de l'envoi et la création par /api/agent — jamais une erreur.
   */
  pending?: boolean;
};

type AgentMessagesKey = readonly ["agent/messages", string];

// L'URL /api/messages est aussi lue par le provider Chat
// (hooks/use-active-chat.tsx). Deux hooks, deux fetchers, une seule entrée de
// cache si la clé est l'URL brute : la requête dédupliquée est alors celle du
// hook monté en premier, et le résultat dépend de l'ordre de montage. Le
// préfixe de clé isole l'Agent sans changer l'URL appelée.
function agentMessagesKey(chatId: string): AgentMessagesKey {
  return ["agent/messages", chatId];
}

async function fetchAgentMessages(
  key: AgentMessagesKey
): Promise<AgentChatPayload> {
  const response = await fetch(apiEndpoints.messagesForChat(key[1]));
  if (response.status === 404) {
    return { messages: [], pending: true };
  }
  if (!response.ok) {
    throw new Error(`messages HTTP ${response.status}`);
  }
  return (await response.json()) as AgentChatPayload;
}

function isEmptyAssistantBubble(message: ChatMessage): boolean {
  if (message.role !== "assistant") {
    return false;
  }
  const parts = message.parts ?? [];
  return !parts.some((part) => {
    if (part.type === "text") {
      return Boolean(part.text?.trim());
    }
    if (part.type === "reasoning") {
      return Boolean((part as { text?: string }).text?.trim());
    }
    if (part.type === "file" || (part as { type?: string }).type === "error") {
      return true;
    }
    return (
      typeof part.type === "string" &&
      (part.type.startsWith("tool-") || part.type === "dynamic-tool")
    );
  });
}

export function useAgentChat({
  chatId,
  isNewChat,
  mode = "agent",
  modelId,
  onModelResolved,
  visibility,
}: {
  chatId: string;
  isNewChat: boolean;
  mode?: "agent" | "plan";
  modelId: string;
  onModelResolved?: (modelId: string) => void;
  visibility: VisibilityType;
}) {
  const { applyDataPart, state: streamState } = useAgentStream();
  const { setWaitingStatus } = useDataStream();
  const { mutate } = useSWRConfig();

  const [errorState, setErrorState] = useState<{
    chatId: string;
    message: string;
  } | null>(null);
  const errorMessage =
    errorState?.chatId === chatId ? errorState.message : null;
  const pendingTruncationRef = useRef<{
    chatId: string;
    removed: ChatMessage[];
    targetMessageId: string;
  } | null>(null);
  const streamStateRef = useRef(streamState);
  streamStateRef.current = streamState;

  const optionsRef = useRef<AgentRequestOptions>(EMPTY_OPTIONS);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const modelIdRef = useRef(modelId);
  modelIdRef.current = modelId;
  const visibilityRef = useRef(visibility);
  visibilityRef.current = visibility;

  // Conversation créée par ce client : l'URL est poussée à l'envoi, alors que
  // la ligne n'existe en base qu'une fois /api/agent l'a créée. Tant que ce
  // repère est posé, /api/messages ne peut pas être la source de vérité de
  // l'affichage — le flux, lui, l'est.
  const locallyCreatedChatIdRef = useRef<string | null>(null);

  const isInFlight = useIsInFlightChat(chatId);

  const { data: chatData, isLoading } = useSWR<
    AgentChatPayload,
    AgentMessagesKey
  >(
    isNewChat || isInFlight ? null : agentMessagesKey(chatId),
    fetchAgentMessages,
    {
      revalidateOnFocus: false,
    }
  );

  const initialMessages: ChatMessage[] = isNewChat
    ? []
    : ((chatData?.messages as ChatMessage[] | undefined) ?? []);

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    regenerate,
    resumeStream,
    addToolApprovalResponse,
  } = useChat<ChatMessage>({
    generateId: generateUUID,
    id: chatId,
    messages: initialMessages,
    onData: (dataPart) => {
      if (dataPart.type === "data-chat-created") {
        upsertChatInHistoryCache(mutate, dataPart.data);
        mutate(unstable_serialize(getChatHistoryPaginationKey));
        return;
      }
      if (dataPart.type === "data-chat-title") {
        mutate(unstable_serialize(getChatHistoryPaginationKey));
        return;
      }
      if (
        dataPart.type === "data-agent-run" &&
        dataPart.data.model &&
        dataPart.data.model !== modelIdRef.current
      ) {
        onModelResolved?.(dataPart.data.model);
      }
      // Le statut d'attente est partagé avec le Chat : « Agent travaille… »
      // s'affiche pendant le premier chunk, comme pour une réponse classique.
      if (dataPart.type === "data-waiting-status") {
        setWaitingStatus(dataPart.data);
        return;
      }
      if (
        dataPart.type === "data-usage" ||
        (dataPart.type === "data-agent-tool" &&
          dataPart.data.status === "completed" &&
          (dataPart.data.toolId === "generate_image" ||
            dataPart.data.toolId === "generate_audio"))
      ) {
        void refreshSettingsForce({ coalesce: false });
      }
      applyDataPart(dataPart);
    },
    onError: (error) => {
      const message = formatUserFacingAiError(error);
      setErrorState({ chatId, message });

      const pendingTruncation = pendingTruncationRef.current;
      pendingTruncationRef.current = null;
      setMessages((current) => {
        const withoutEmptyAssistant = current.filter(
          (item, idx) =>
            !(idx === current.length - 1 && isEmptyAssistantBubble(item))
        );
        if (
          pendingTruncation &&
          pendingTruncation.chatId === chatId &&
          pendingTruncation.removed.length > 0
        ) {
          return [...withoutEmptyAssistant, ...pendingTruncation.removed];
        }
        return withoutEmptyAssistant;
      });

      const currentRun = streamStateRef.current.run;
      applyDataPart({
        data: {
          ...(currentRun ?? {
            model: modelIdRef.current,
            reasoningLevel: optionsRef.current.reasoningLevel ?? "medium",
            runId: generateUUID(),
          }),
          error: message,
          status: "failed",
        },
        type: "data-agent-run",
      });

      // Un retry peut retrouver un run déjà créé : la base restaure sa
      // timeline même si le transport a perdu la réponse initiale.
      mutate(apiEndpoints.agentRunsForChat(chatId));
      toast.error(message);
    },
    onFinish: () => {
      pendingTruncationRef.current = null;
      mutate(unstable_serialize(getChatHistoryPaginationKey));
      // Fin de run : l'historique persisté (timeline, usage, actions
      // suggérées) est revalidé — le flux ne sert qu'aux mises à jour live.
      mutate(apiEndpoints.agentRunsForChat(chatId));
    },
    // Reprise du MÊME run, uniquement sur une action explicite de
    // l'utilisateur : une approbation accordée, ou une réponse enregistrée par
    // la carte de clarification. Une simple sortie d'outil ne relance JAMAIS
    // le run : un run qui attend une réponse ne doit pas avancer sans elle.
    sendAutomaticallyWhen: ({ messages: currentMessages }) => {
      const lastMessage = currentMessages.at(-1);
      if (!lastMessage) {
        return false;
      }
      return Boolean(lastMessage.parts?.some(isResumeTriggerPart));
    },
    transport: new DefaultChatTransport({
      api: apiUrl("/api/agent"),
      fetch: fetchWithErrorHandlers,
      prepareReconnectToStreamRequest: () => ({
        api: apiEndpoints.chatStream(chatId),
      }),
      prepareSendMessagesRequest(request) {
        const lastMessage = request.messages.at(-1);
        const isContinuation = lastMessage?.role !== "user";
        const options = optionsRef.current;
        return {
          body: {
            assistantId: options.assistantId || undefined,
            audioEnabled: options.audioEnabled || undefined,
            enabledCategories: options.enabledCategories,
            forceWeb: options.forceWeb || undefined,
            id: request.id,
            imageEnabled: options.imageEnabled || undefined,
            mcpServerIds:
              options.mcpServerIds.length > 0
                ? options.mcpServerIds
                : undefined,
            memoryEnabled:
              modeRef.current === "plan"
                ? undefined
                : options.memoryEnabled || undefined,
            mode: modeRef.current,
            modelId: modelIdRef.current,
            ...(isContinuation
              ? { messages: request.messages }
              : {
                  message: lastMessage,
                  projectId: options.projectId,
                }),
            // `undefined` et non `null` : la clé disparaît du JSON, ce qui laisse
            // `resolveAgentReasoning` appliquer le niveau du compte.
            reasoningLevel: options.reasoningLevel ?? undefined,
            skillId: options.skillId || undefined,
            skillParams: options.skillParams ?? undefined,
            tasksEnabled:
              modeRef.current === "plan"
                ? true
                : options.tasksEnabled || undefined,
            toolMode: options.toolMode,
            visibility: visibilityRef.current,
            ...request.body,
          },
        };
      },
    }),
  });

  // Miroir du statut du flux pour l'effet d'hydratation ci-dessous : lire `status`
  // directement l'ajouterait aux dépendances et rejouerait l'hydratation à chaque
  // transition de statut.
  const statusRef = useRef(status);
  statusRef.current = status;

  // Le repère « créé localement » vaut pour la conversation courante seulement :
  // rouvrir une conversation existante doit pouvoir s'hydrater normalement. La
  // comparaison se fait pendant le rendu (même idiomme que newChatIdRef dans
  // use-active-chat) parce qu'un effet ne serait pas rejoué sur un changement de
  // chatId dont aucune valeur réactive n'a bougé.
  const hydratedForChatIdRef = useRef(chatId);
  if (hydratedForChatIdRef.current !== chatId) {
    hydratedForChatIdRef.current = chatId;
    locallyCreatedChatIdRef.current = null;
    pendingTruncationRef.current = null;
  }

  // Chargement initial d'une conversation existante : une seule fois par chat.
  //
  // Deux interdits absolus. Le premier : une conversation que ce client vient
  // de créer — /api/messages répond avant que /api/agent n'ait enregistré le
  // message utilisateur, donc avec un tableau vide ou sans l'échange, et
  // l'écrire par-dessus useChat effaçait la réponse en cours de streaming
  // (l'agent « ne répondait jamais »). Le second : un flux en cours — même
  // réponse, même conséquence, cette fois en pleine génération.
  const loadedChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (isNewChat) {
      return;
    }
    if (locallyCreatedChatIdRef.current === chatId) {
      return;
    }
    if (status !== "ready") {
      return;
    }
    if (loadedChatIdRef.current === chatId) {
      return;
    }
    if (
      chatData?.messages &&
      (chatData.chatId === chatId || !chatData.chatId)
    ) {
      loadedChatIdRef.current = chatId;
      // BUG-58 : fusionner par identifiant pour conserver tout message optimiste
      // éventuellement envoyé avant la fin du chargement initial.
      setMessages((prev) => {
        const remote = chatData.messages as ChatMessage[];
        if (prev.length === 0) return remote;
        const remoteIds = new Set(remote.map((m) => m.id));
        const localOnly = prev.filter((m) => !remoteIds.has(m.id));
        return localOnly.length > 0 ? [...remote, ...localOnly] : remote;
      });
    }
  }, [chatId, chatData, isNewChat, setMessages, status]);

  // Reprise automatique après refresh : le serveur rejoue le flux resumable.
  const resumedChatIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (isNewChat || initialMessages.length === 0) {
      return;
    }
    if (resumedChatIdRef.current === chatId) {
      return;
    }
    if (initialMessages.at(-1)?.role !== "user") {
      return;
    }
    resumedChatIdRef.current = chatId;
    resumeStream().catch(() => {});
  }, [chatId, initialMessages, isNewChat, resumeStream]);

  useEffect(() => {
    if (status === "submitted" || status === "ready" || status === "error") {
      setWaitingStatus(undefined);
    }
    if (status === "ready" || status === "error") {
      clearInFlightChat(chatId);
    }
  }, [chatId, status, setWaitingStatus]);

  const sendTask = useCallback(
    ({
      attachments = [],
      options,
      resumeFromRunId,
      text,
    }: {
      attachments?: Attachment[];
      options?: AgentRequestOptions;
      resumeFromRunId?: string;
      text: string;
    }) => {
      setErrorState(null);
      pendingTruncationRef.current = null;
      const requestOptions = options ?? optionsRef.current;
      if (options) {
        // Le transport lit optionsRef pendant la préparation de la requête.
        // On conserve donc les options one-shot jusqu'à l'envoi effectif, puis
        // on les remet à zéro pour le prochain message.
        optionsRef.current = requestOptions;
      }
      if (typeof window !== "undefined") {
        // Avant le pushState : dès que l'URL devient /chat/<id>, isNewChat
        // passe à false et la clé /api/messages s'active. Le repère interdit
        // à cette réponse d'écraser l'état du flux qu'on lance ici.
        // Le même identifiant est marqué « en vol » pour que le changement
        // d'adresse ne coupe pas la génération.
        locallyCreatedChatIdRef.current = chatId;
        markInFlightChat(chatId);
        window.history.pushState({}, "", apiEndpoints.chatPath(chatId));
      }
      if (isNewChat) {
        upsertChatInHistoryCache(mutate, {
          id: chatId,
          mode: modeRef.current,
          projectId: requestOptions.projectId,
          title: deriveInitialChatTitle(text),
          visibility: visibilityRef.current,
        });
      }
      const request = sendMessage(
        {
          parts: [
            ...attachments.map((attachment) => ({
              mediaType: attachment.contentType,
              name: attachment.name,
              type: "file" as const,
              url: attachment.url,
            })),
            { text, type: "text" as const },
          ],
          role: "user" as const,
        },
        resumeFromRunId ? { body: { resumeFromRunId } } : undefined
      );
      if (options) {
        void Promise.resolve(request)
          .finally(() => {
            optionsRef.current = clearOneShotOptions(
              requestOptions,
              modeRef.current
            );
          })
          .catch(() => {});
      }
    },
    [chatId, isNewChat, mutate, sendMessage]
  );

  const runId = streamState.run?.runId ?? null;

  // Enregistrement d'une réponse à un questionnaire : le serveur valide et
  // persiste (autorité unique), puis le message local est marqué « répondu »
  // pour que la reprise du même run soit déclenchée. Le contenu transmis au
  // modèle est toujours relu depuis la base, jamais depuis ce marqueur.
  const submitUserInputAnswer = useCallback(
    async ({
      answers,
      requestId,
      revision,
      runId: answeredRunId,
      toolCallId,
    }: {
      answers: { questionId: string; value: unknown }[];
      requestId: string;
      revision: number;
      runId?: string;
      toolCallId: string;
    }): Promise<SubmitUserInputResult> => {
      // Le run vient de l'état de flux quand il existe, sinon de la sortie
      // persistée de la question (après un refresh) : jamais d'un identifiant
      // fabriqué côté client.
      const targetRunId = runId ?? answeredRunId ?? "";
      if (!targetRunId) {
        return {
          message:
            "Ce run n'est plus joignable : rechargez la conversation avant de répondre.",
          ok: false,
        };
      }
      try {
        const response = await fetch(
          apiEndpoints.agentRunUserInput(targetRunId),
          {
            body: JSON.stringify({ answers, requestId, revision }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }
        );
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
          message?: string;
          ok?: boolean;
        } | null;
        if (!response.ok || !payload?.ok) {
          return {
            message:
              payload?.message ??
              "Votre réponse n'a pas pu être enregistrée. Réessayez.",
            ok: false,
          };
        }
        setMessages((current) =>
          current.map((message) => ({
            ...message,
            parts: (message.parts ?? []).map((part) => {
              const candidate = part as { toolCallId?: string };
              if (candidate.toolCallId !== toolCallId) {
                return part;
              }
              // Marqueur local : la réponse faisant autorité est relue depuis
              // la base par le serveur à la reprise, jamais depuis ce champ. Les
              // données du questionnaire sont conservées pour que la carte
              // reste lisible (question + réponse) après l'envoi.
              const current = (part as { output?: unknown }).output;
              return {
                ...part,
                output: {
                  ...(current && typeof current === "object" ? current : {}),
                  answered: true,
                  answers,
                  status: "answered",
                },
                state: "output-available",
              } as unknown as AgentMessagePart;
            }),
          }))
        );
        return { ok: true };
      } catch {
        return {
          message: "Connexion impossible : votre réponse n'a pas été envoyée.",
          ok: false,
        };
      }
    },
    [runId, setMessages]
  );

  // Stop : on annule le flux côté client, puis on confirme côté serveur pour
  // que le run soit marqué « cancelled » et que les étapes déjà réalisées
  // restent intactes.
  const stopRun = useCallback(async () => {
    stop();
    const pendingTruncation = pendingTruncationRef.current;
    if (pendingTruncation && pendingTruncation.chatId === chatId) {
      pendingTruncationRef.current = null;
      if (pendingTruncation.removed.length > 0) {
        setMessages((current) => {
          const targetIdx = current.findIndex(
            (entry) => entry.id === pendingTruncation.targetMessageId
          );
          const base =
            targetIdx >= 0 ? current.slice(0, targetIdx + 1) : current;
          const known = new Set(base.map((entry) => entry.id));
          const restored = pendingTruncation.removed.filter(
            (entry) => !known.has(entry.id)
          );
          return restored.length > 0 ? [...base, ...restored] : base;
        });
      }
    }
    if (!runId) {
      return;
    }
    try {
      await fetch(apiEndpoints.agentRunById(runId), { method: "DELETE" });
    } catch {
      // Sans confirmation, le serveur clôturera le run à la déconnexion.
    }
  }, [chatId, runId, setMessages, stop]);

  const regenerateTruncated = useCallback(
    ({
      removedMessages,
      targetMessageId,
      variant,
    }: {
      removedMessages: ChatMessage[];
      targetMessageId: string;
      variant?: "default" | "shorter" | "longer";
    }) => {
      setErrorState(null);
      pendingTruncationRef.current = {
        chatId,
        removed: removedMessages,
        targetMessageId,
      };
      locallyCreatedChatIdRef.current = chatId;
      markInFlightChat(chatId);
      regenerate({
        body: {
          ...(variant && variant !== "default"
            ? { regenerateVariant: variant }
            : {}),
          truncateAfterMessageId: targetMessageId,
        },
      });
    },
    [chatId, regenerate]
  );

  const clearErrorMessage = useCallback(() => {
    setErrorState(null);
  }, []);

  return {
    addToolApprovalResponse,
    chatId,
    clearErrorMessage,
    errorMessage,
    hasHistory: initialMessages.length > 0,
    isLoading: isNewChat ? false : isLoading,
    messages,
    regenerate,
    regenerateTruncated,
    runId,
    sendTask,
    setMessages,
    setRequestOptions: (options: AgentRequestOptions) => {
      optionsRef.current = options;
    },
    status,
    stopRun,
    submitUserInputAnswer,
  };
}

export { toToolActivity };
