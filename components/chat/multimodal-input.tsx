"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import equal from "fast-deep-equal";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  type Dispatch,
  memo,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR, { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useWindowSize } from "usehooks-ts";
import { AgentSelectorCompact } from "@/components/agents/agent-selector";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { CloudFilePickerDialog } from "@/components/chat/cloud-file-picker-dialog";
import {
  ComposerSendButton,
  composerShellChildClass,
} from "@/components/chat/composer-primitives";
import { AttachmentPreviewItem } from "@/components/chat/input/attachment-preview-item";
import {
  AgentChip,
  PendingToolsChips,
  ProjectChip,
  QuotedMessageChip,
  SkillChip,
} from "@/components/chat/input/context-chips";
import {
  EditingBanner,
  GhostBanner,
  NoToolsWarning,
  QuotaBanner,
} from "@/components/chat/input/input-banners";
import { renderHighlightedMentions } from "@/components/chat/input/mention-utils";
import { PlusMenuButton } from "@/components/chat/input/plus-menu";
import { StopButton } from "@/components/chat/input/stop-button";
import { useDrafts } from "@/components/chat/input/use-drafts";
import { useModelCapabilities } from "@/components/chat/input/use-model-capabilities";
import { useQuotaMeter } from "@/components/chat/input/use-quota-meter";
import { VoiceRecorderButton } from "@/components/chat/input/voice-recorder-button";
import {
  MentionMenu,
  type MentionSelectPayload,
} from "@/components/chat/mention-menu";
import { ModelSelectorCompact } from "@/components/chat/model-selector-compact";
import { PreviewAttachment } from "@/components/chat/preview-attachment";
import { QuizConfigDialog } from "@/components/chat/quiz-config-dialog";
import { getChatHistoryPaginationKey } from "@/components/chat/sidebar-history";
import { SkillParamsDialog } from "@/components/chat/skill-params-dialog";
import {
  type SlashCommand,
  SlashCommandMenu,
} from "@/components/chat/slash-commands";
import { SuggestedActions } from "@/components/chat/suggested-actions";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import { ChatVoiceButton } from "@/components/voice/chat-voice-button";
import { useActiveChat } from "@/hooks/use-active-chat";
import {
  MAX_FILES_PER_MESSAGE,
  useChatAttachments,
} from "@/hooks/use-chat-attachments";
import { useComposerTriggers } from "@/hooks/use-composer-triggers";
import { useProjects } from "@/hooks/use-projects";
import { useTier } from "@/hooks/use-tier";
import { chatModels } from "@/lib/ai/models";
import { asArray, jsonArray, jsonObject } from "@/lib/api/client-fetch";
import { memoryLimitForTier } from "@/lib/auth/plan";
import { markInFlightChat } from "@/lib/chat/in-flight";
import {
  formatQuotedMessagePrompt,
  type PendingQuotedMessage,
} from "@/lib/chat/quoted-message";
import { runSlashCommand } from "@/lib/chat/slash-commands";
import { executeCustomCommand } from "@/lib/commands/exec";
import type { Agent, CustomCommand, McpServer, Skill } from "@/lib/db/schema";
import { readToolIds } from "@/lib/plugins/core/tool-effect";
import type { PluginCatalogEntry } from "@/lib/plugins/core/types";
import type { Attachment, ChatMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

function PureMultimodalInput({
  chatId,
  input,
  setInput,
  status,
  stop,
  attachments,
  setAttachments,
  messages,
  setMessages,
  sendMessage,
  className,
  selectedVisibilityType,
  selectedModelId,
  onModelChange,
  editingMessage,
  onCancelEdit,
  isLoading,
}: {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  status: UseChatHelpers<ChatMessage>["status"];
  stop: () => void;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  messages: UIMessage[];
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  sendMessage:
    | UseChatHelpers<ChatMessage>["sendMessage"]
    | (() => Promise<void>);
  className?: string;
  selectedVisibilityType: VisibilityType;
  selectedModelId: string;
  onModelChange?: (modelId: string) => void;
  editingMessage?: ChatMessage | null;
  onCancelEdit?: () => void;
  isLoading?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isNewChatInput = !pathname?.includes("/chat/");
  const { setTheme, resolvedTheme } = useTheme();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const { width } = useWindowSize();
  const hasAutoFocused = useRef(false);
  const isMobileWidth = width ? width < 768 : false;

  useEffect(() => {
    if (!hasAutoFocused.current && width && !isMobileWidth) {
      const timer = setTimeout(() => {
        textareaRef.current?.focus();
        hasAutoFocused.current = true;
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [width, isMobileWidth]);

  const [cloudPickerOpen, setCloudPickerOpen] = useState(false);
  const [quizDialogOpen, setQuizDialogOpen] = useState(false);

  const {
    pendingProject,
    setPendingProject,
    clearPendingProject,
    activeSkill,
    setActiveSkill,
    clearActiveSkill,
    activeAgent,
    setActiveAgent,
    clearActiveAgent,
    pendingTools,
    togglePendingTool,
    setPendingTools,
    clearPendingTools,
    setPendingCommand,
    setSkillParamValues,
    isGhostMode,
    toggleGhostMode,
    resetChat,
    clearPendingCommand,
  } = useActiveChat();
  const [quotedMessage, setQuotedMessage] =
    useState<PendingQuotedMessage | null>(null);
  const { clearCurrentDraft } = useDrafts({
    chatId,
    input,
    isNewChatInput,
    setAttachments,
    setInput,
    setPendingTools,
    setQuotedMessage,
    textareaRef,
  });

  const { isFree, raw: tierRaw } = useTier();
  const { projects, isLoading: isProjectsLoading } = useProjects();

  // `/delete` et `/purge` invalidaient le cache sans le faire : la barre
  // latérale continuait d'afficher les discussions supprimées jusqu'à la
  // revalidation aléatoire suivante. Même paire que le renommage d'en-tête.
  const { mutate: mutateGlobal } = useSWRConfig();
  const invalidateHistory = useCallback(
    () => mutateGlobal(unstable_serialize(getChatHistoryPaginationKey)),
    [mutateGlobal]
  );

  // Ces fetchers ne doivent jamais renvoyer autre chose qu'un tableau (ou un
  // objet) exploitable : le `= []` par défaut de SWR ne couvre que `undefined`,
  // donc une réponse non-2xx — dont l'enveloppe d'erreur JSON
  // `{ code, message, status }` — empoisonnait le cache et faisait lever
  // `skills.map is not a function` dès l'ouverture du menu @, sur toute la
  // page. `jsonArray`/`jsonObject` refusent la mauvaise forme et laissent SWR
  // réessayer ; `asArray` ferme le verrou à la lecture.
  //
  // Les Skills sont disponibles pour tous les forfaits (y compris Free).
  const { data: userSkillsData } = useSWR<Skill[]>(
    "/api/skills",
    (url: string) => jsonArray<Skill>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userSkills = useMemo(
    () => asArray<Skill>(userSkillsData),
    [userSkillsData]
  );
  // Plugins installés et activés — ouverts à tous les forfaits, donc proposés
  // aussi dans la mention @ d'un compte Free.
  const { data: pluginsData } = useSWR<{ plugins: PluginCatalogEntry[] }>(
    "/api/plugins",
    (url: string) => jsonObject<{ plugins: PluginCatalogEntry[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const installedPlugins = useMemo(
    () =>
      asArray<PluginCatalogEntry>(pluginsData?.plugins).filter(
        (plugin) => plugin.installed && plugin.enabled
      ),
    [pluginsData]
  );
  const { data: mcpData } = useSWR<{ servers: McpServer[] }>(
    "/api/mcp",
    (url: string) => jsonObject<{ servers: McpServer[] }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userMcpServers = useMemo(
    () => asArray<McpServer>(mcpData?.servers),
    [mcpData]
  );
  const { data: userAgentsData } = useSWR<{
    agents: Agent[];
    limit: number | null;
  }>(
    // Les bots sont ouverts à tous les forfaits (quota de 8 en Free) : le menu
    // @ doit les proposer à un compte Free, contrairement aux commandes
    // personnalisées, qui restent payantes ci-dessous.
    "/api/agents",
    (url: string) => jsonObject<{ agents: Agent[]; limit: number | null }>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const userAgents = useMemo(
    () => asArray<Agent>(userAgentsData?.agents),
    [userAgentsData]
  );
  const { data: customCommandsData } = useSWR<CustomCommand[]>(
    isFree ? null : "/api/commands?kind=slash",
    (url: string) => jsonArray<CustomCommand>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const customCommands = useMemo(
    () => asArray<CustomCommand>(customCommandsData),
    [customCommandsData]
  );
  const { data: customMentionCommandsData } = useSWR<CustomCommand[]>(
    isFree ? null : "/api/commands?kind=mention",
    (url: string) => jsonArray<CustomCommand>(url),
    { dedupingInterval: 30_000, revalidateOnFocus: false }
  );
  const customMentionCommands = useMemo(
    () => asArray<CustomCommand>(customMentionCommandsData),
    [customMentionCommandsData]
  );

  // Quota de mémoire de la portée du prochain message. Le serveur ignore
  // l'agent en Free : même règle ici, sinon on jugerait le quota d'un scope
  // que la requête n'écrira jamais.
  const { data: memoryQuotaData } = useSWR<{
    limit: number;
    memories: unknown[];
  }>(
    !isFree && activeAgent?.id
      ? `/api/memory?agentId=${activeAgent.id}`
      : "/api/memory",
    (url: string) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    { dedupingInterval: 15_000, revalidateOnFocus: false }
  );
  const fallbackLimit = memoryLimitForTier(tierRaw);
  const memoryLimit =
    typeof memoryQuotaData?.limit === "number" && memoryQuotaData.limit > 0
      ? memoryQuotaData.limit
      : fallbackLimit;
  const memoryCount = Array.isArray(memoryQuotaData?.memories)
    ? memoryQuotaData.memories.length
    : 0;
  const memoryAtLimit = Boolean(
    memoryLimit > 0 &&
      Array.isArray(memoryQuotaData?.memories) &&
      memoryCount >= memoryLimit
  );

  // Enrichir pendingProject avec données fraîches (nom/couleur) quand la liste arrive
  useEffect(() => {
    if (!pendingProject || projects.length === 0) {
      return;
    }
    const found = projects.find((p) => p.id === pendingProject.id);
    if (
      found &&
      (found.name !== pendingProject.name ||
        found.color !== pendingProject.color ||
        found.icon !== pendingProject.icon)
    ) {
      setPendingProject({
        color: found.color,
        icon: found.icon,
        id: found.id,
        name: found.name,
      });
    }
  }, [projects, pendingProject, setPendingProject]);

  const {
    costAiLimit,
    costAiUsed,
    costPercent,
    isQuotaExhausted,
    liveSessionTokens,
  } = useQuotaMeter();

  // Capacités du modèle sélectionné (source unique via /api/models)
  const { hasStrictCaps, hasVisionSupport, supportsTools } =
    useModelCapabilities(selectedModelId);

  // Vider les outils si le modèle ne supporte pas les tools
  useEffect(() => {
    if (!supportsTools && pendingTools.length > 0) {
      clearPendingTools();
      toast.warning(
        "Outils désactivés : ce modèle ne prend pas en charge les outils (tools)."
      );
    }
  }, [supportsTools, pendingTools.length, clearPendingTools]);

  const {
    dismissUploadFailure,
    fileInputRef,
    uploadQueue,
    handleFileChange,
    handleCloudAttachments,
    resetUploadedBytes,
    uploadFailures,
  } = useChatAttachments({
    attachments,
    hasStrictCaps,
    hasVisionSupport,
    setAttachments,
    textareaRef,
  });

  const handleSlashCommand = useCallback(
    async (cmd: SlashCommand) => {
      // B6 : une commande lancée pendant qu'on édite un message quittait
      // l'input sans quitter le mode édition. Le placeholder restait
      // « Modifier votre message… » et le prochain Enter envoyait un message
      // VIDE. On sort donc du mode édition avant d'exécuter quoi que ce soit.
      if (editingMessage) {
        onCancelEdit?.();
      }
      // Le vidage de l'input est fait par `handleSlashSelect`
      // (hooks/use-composer-triggers) : c'est le seul point partagé avec le
      // composer Agent, qui ne vidait rien.
      await runSlashCommand(cmd, {
        chatId,
        clearPendingTools,
        invalidateHistory,
        isGhostMode,
        onOpenQuizConfig: () => setQuizDialogOpen(true),
        pendingTools,
        resetChat,
        resolvedTheme,
        router,
        setActiveAgent,
        setActiveSkill,
        setInput,
        setPendingCommand: clearPendingCommand,
        setTheme,
        stopStream: stop,
        toggleGhostMode,
        togglePendingTool,
        userAgents,
        userSkills,
      });
    },
    [
      chatId,
      clearPendingCommand,
      clearPendingTools,
      editingMessage,
      invalidateHistory,
      isGhostMode,
      onCancelEdit,
      pendingTools,
      resetChat,
      resolvedTheme,
      router,
      setActiveAgent,
      setActiveSkill,
      setInput,
      setTheme,
      stop,
      toggleGhostMode,
      togglePendingTool,
      userAgents,
      userSkills,
    ]
  );

  const handleMentionSuggestion = useCallback(
    (payload: MentionSelectPayload) => {
      if (payload.type === "skill") {
        setActiveSkill(payload.skill);
        toast.success(
          `Compétence appliquée à la discussion : ${payload.skill.name}`
        );
      } else if (payload.type === "plugin") {
        // Seule la lecture est servie par le canal Chat : demander une écriture
        // au serveur serait lui réclamer un outil qu'il n'instancie pas ici.
        for (const pluginToolId of readToolIds(payload.plugin)) {
          if (!pendingTools.includes(pluginToolId as any)) {
            togglePendingTool(pluginToolId as any);
          }
        }
        toast.success(
          `Plugin activé pour le prochain message : ${payload.plugin.name}`
        );
      } else if (payload.type === "mcp") {
        const mcpKey = `mcp:${payload.server.id}`;
        if (
          !pendingTools.includes(mcpKey as any) &&
          !pendingTools.includes("mcp" as any)
        ) {
          togglePendingTool(mcpKey as any);
        }
        toast.success(`Serveur MCP ciblé : ${payload.server.name}`);
      } else if (payload.type === "project") {
        setPendingProject({
          color: payload.project.color,
          icon: payload.project.icon,
          id: payload.project.id,
          name: payload.project.name,
        });
        toast.success(
          `Conversations enregistrées dans : ${payload.project.name}`
        );
      } else if (payload.type === "agent") {
        setActiveAgent(payload.agent);
        toast.success(
          `Modèle d'agent activé : ${payload.agent.name} — modèle ${(payload.agent as any).defaultModelId}`
        );
      } else if (payload.type === "system") {
        if (payload.action === "web") {
          togglePendingTool("webSearch" as any);
          toast.success("Outil Recherche Web activé !");
        } else if (payload.action === "planning") {
          toast.success("Référence à la planification ajoutée !");
        } else if (payload.action === "library") {
          toast.success("Référence au stockage ajoutée !");
        }
      } else if (payload.type === "memory") {
        if (!pendingTools.includes("memory")) {
          togglePendingTool("memory");
        }
        toast.success(
          "Mémoire activée pour le prochain message — l'IA pourra retenir ou retrouver des informations"
        );
      }
    },
    [
      pendingTools,
      setActiveAgent,
      setActiveSkill,
      setPendingProject,
      togglePendingTool,
    ]
  );

  const handleCustomMention = useCallback(
    (command: CustomCommand) => {
      executeCustomCommand(command, {
        agents: userAgents,
        router,
        setActiveAgent: setActiveAgent as any,
        setActiveSkill: setActiveSkill as any,
        setPendingCommand,
        skills: userSkills,
        toast: (opts) => {
          if (opts.type === "error") {
            toast.error(opts.description);
          } else {
            toast.success(opts.description);
          }
        },
        togglePendingTool: togglePendingTool as any,
      });

      return ["agent", "mcp", "skill", "tools"].includes(command.actionType)
        ? `@${command.trigger}`
        : null;
    },
    [
      router,
      setActiveAgent,
      setPendingCommand,
      setActiveSkill,
      togglePendingTool,
      userAgents,
      userSkills,
    ]
  );

  const resolveMention = useCallback(
    (payload: MentionSelectPayload) => {
      if (
        (payload.type === "skill" ||
          payload.type === "mcp" ||
          payload.type === "plugin" ||
          (payload.type === "system" && payload.action === "web")) &&
        !supportsTools
      ) {
        toast.warning(
          "Ce modèle ne prend pas en charge les outils (tools). Les compétences et MCP sont indisponibles."
        );
        return false;
      }
      if (payload.type === "memory" && memoryAtLimit) {
        toast.warning(
          `Limite de mémoires atteinte (${memoryCount}/${memoryLimit}) — libérez de l'espace dans l'onglet Mémoire des paramètres.`
        );
        return false;
      }
      return true;
    },
    [memoryAtLimit, memoryCount, memoryLimit, supportsTools]
  );

  const {
    closeMenus,
    filteredSlashCommands,
    customSlashCommands,
    handleMentionSelect,
    handleSlashSelect,
    handleTextareaKeyDown: handleSharedTextareaKeyDown,
    mentionIndex,
    mentionMenuId,
    mentionOpen,
    mentionQuery,
    slashIndex,
    slashMenuId,
    slashOpen,
    slashQuery,
    textareaProps,
  } = useComposerTriggers({
    activeAgent,
    activeSkill,
    clearActiveAgent,
    clearActiveSkill,
    clearCurrentDraft,
    clearPendingProject,
    customCommands,
    customMentionCommands,
    input,
    installedPlugins,
    isFree,
    isNewChatInput,
    mcpServers: userMcpServers,
    memoryAtLimit,
    memoryLimit,
    mode: "chat",
    onCustomCommand: handleCustomMention,
    onSlashCommand: handleSlashCommand,
    onSuggestionSelect: handleMentionSuggestion,
    pendingProject,
    pendingTools,
    projects,
    resolveMention,
    setInput,
    skills: userSkills,
    supportsTools,
    textareaRef,
    togglePendingTool,
    userAgents,
  });

  const [skillParamsDialogOpen, setSkillParamsDialogOpen] = useState(false);

  const skillParamsList = useMemo(
    () =>
      Array.isArray((activeSkill as any)?.parameters)
        ? ((activeSkill as any).parameters as Array<{ name?: string }>).filter(
            (p) => p?.name
          )
        : [],
    [activeSkill]
  );

  const doSendCurrentMessage = useCallback(() => {
    markInFlightChat(chatId);
    if (!isGhostMode) {
      window.history.pushState(
        {},
        "",
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/chat/${chatId}`
      );
    }

    const outgoingText = quotedMessage
      ? formatQuotedMessagePrompt(quotedMessage, input)
      : input;

    sendMessage({
      parts: [
        ...attachments.map((attachment) => ({
          mediaType: attachment.contentType,
          name: attachment.name,
          pathname: attachment.pathname,
          type: "file" as const,
          url: attachment.url,
        })),
        {
          text: outgoingText,
          type: "text",
        },
      ],
      role: "user",
    });

    setAttachments([]);
    setInput("");
    setQuotedMessage(null);
    resetUploadedBytes();
    // Le message est parti : le brouillon local n'a plus de raison d'exister.
    // En cas d'échec réseau, le contenu reste dans le dernier message affiché
    // (voir la garde anti-doublon sur status === "error").
    clearCurrentDraft();

    if (width && width > 768) {
      textareaRef.current?.focus();
    }
  }, [
    input,
    quotedMessage,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    width,
    chatId,
    isGhostMode,
    resetUploadedBytes,
    clearCurrentDraft,
  ]);

  const handleSkillParamsSubmit = useCallback(
    (values: Record<string, string>) => {
      setSkillParamValues(values);
      doSendCurrentMessage();
    },
    [doSendCurrentMessage, setSkillParamValues]
  );

  const submitForm = useCallback(() => {
    if (isQuotaExhausted) {
      toast.error(
        "Votre limite hebdomadaire d'usage mAI est atteinte (100%). Consultez les forfaits pour continuer."
      );
      return;
    }

    if (attachments.length > 0 && !hasVisionSupport && hasStrictCaps) {
      toast.error(
        "Ce modèle ne prend pas en charge les fichiers. Retirez les pièces jointes ou changez de modèle."
      );
      return;
    }

    if (attachments.length > MAX_FILES_PER_MESSAGE) {
      toast.error(
        `Maximum ${MAX_FILES_PER_MESSAGE} fichiers par message. Retirez des pièces jointes.`
      );
      return;
    }

    // Paramètres dynamiques du skill actif : saisie avant envoi (one-shot)
    if (skillParamsList.length > 0) {
      setSkillParamsDialogOpen(true);
      return;
    }

    doSendCurrentMessage();
  }, [
    isQuotaExhausted,
    attachments,
    hasVisionSupport,
    hasStrictCaps,
    skillParamsList,
    doSendCurrentMessage,
  ]);

  // Bloquer le drag & drop si le modèle ne supporte pas vision/fichiers
  useEffect(() => {
    if (hasVisionSupport || !hasStrictCaps) {
      return;
    }
    const handler = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
        // toast uniquement sur drop, pas sur dragover continu
        if (e.type === "drop") {
          toast.error(
            "Ce modèle ne prend pas en charge les fichiers. Changez de modèle pour glisser-déposer."
          );
        }
      }
    };
    const el = textareaRef.current?.closest("form") || document;
    el.addEventListener("dragover", handler as any);
    el.addEventListener("drop", handler as any);
    return () => {
      el.removeEventListener("dragover", handler as any);
      el.removeEventListener("drop", handler as any);
    };
  }, [hasVisionSupport, hasStrictCaps]);

  const handleSlashClose = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  const handleMentionClose = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  const handlePromptSubmit = useCallback(() => {
    if (mentionOpen || slashOpen) {
      return;
    }

    const exactSlash = input.trim().match(/^\/([\p{L}\p{N}_-]+)$/u);
    if (exactSlash) {
      const query = exactSlash[1].toLowerCase();
      // Les commandes SYSTÈME d'abord, les personnalisées ensuite.
      // `getFilteredSlashCommands` place les customs en tête pour la recherche
      // approximative, où l'utilisateur cherche clairement « sa » commande ;
      // sur une saisie exacte, `/image` est `/image` système et rien d'autre.
      // Une commande custom qui s'y cacherait s'exécuterait à la place de la
      // commande système, sans aucun indice visuel.
      const matches = (item: SlashCommand) =>
        item.name.toLowerCase() === query ||
        item.aliases?.some((alias) => alias.toLowerCase() === query);
      const command =
        filteredSlashCommands.find(
          (item) => item.action !== "custom" && matches(item)
        ) ?? filteredSlashCommands.find(matches);
      if (command) {
        handleSlashSelect(command);
        return;
      }
    }

    if (!input.trim() && attachments.length === 0 && !quotedMessage) {
      return;
    }
    if (attachments.length > 0 && !hasVisionSupport && hasStrictCaps) {
      toast.error(
        "Ce modèle ne prend pas en charge les fichiers. Retirez les pièces jointes ou changez de modèle."
      );
      return;
    }
    if (status === "ready" || status === "error") {
      submitForm();
    } else {
      toast.error("Attendez que le modèle termine sa réponse !");
    }
  }, [
    attachments.length,
    filteredSlashCommands,
    handleSlashSelect,
    hasVisionSupport,
    hasStrictCaps,
    input,
    mentionOpen,
    quotedMessage,
    slashOpen,
    status,
    submitForm,
  ]);

  const handleTextareaKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Escape" && editingMessage && onCancelEdit) {
        event.preventDefault();
        onCancelEdit();
        return;
      }
      handleSharedTextareaKeyDown(event);
    },
    [editingMessage, handleSharedTextareaKeyDown, onCancelEdit]
  );

  // Le hook partagé gère la fermeture retardée après blur.
  const handleTextareaBlur = useCallback(() => {
    closeMenus();
  }, [closeMenus]);

  return (
    <div
      className={cn("relative flex w-full flex-col gap-3 md:gap-4", className)}
      data-app-update-blocked={
        status === "submitted" ||
        status === "streaming" ||
        input.trim().length > 0 ||
        Boolean(quotedMessage) ||
        attachments.length > 0 ||
        uploadQueue.length > 0 ||
        Boolean(editingMessage)
      }
    >
      {isGhostMode ? <GhostBanner toggleGhostMode={toggleGhostMode} /> : null}

      {pendingProject ? (
        <ProjectChip
          clearPendingProject={clearPendingProject}
          pendingProject={pendingProject}
        />
      ) : null}

      {activeAgent ? (
        <AgentChip
          activeAgent={activeAgent}
          clearActiveAgent={clearActiveAgent}
        />
      ) : null}
      {activeSkill ? (
        <SkillChip
          activeSkill={activeSkill}
          clearActiveSkill={clearActiveSkill}
        />
      ) : null}

      {quotedMessage ? (
        <QuotedMessageChip
          clearQuotedMessage={() => setQuotedMessage(null)}
          quotedMessage={quotedMessage}
        />
      ) : null}

      {costPercent >= 75 ? (
        <QuotaBanner
          costAiLimit={costAiLimit}
          costAiUsed={costAiUsed}
          costPercent={costPercent}
          liveSessionTokens={liveSessionTokens}
          tierLabel={tierRaw}
        />
      ) : null}

      {editingMessage && onCancelEdit ? (
        <EditingBanner onCancelEdit={onCancelEdit} />
      ) : null}

      {!editingMessage &&
        !isLoading &&
        messages.length === 0 &&
        attachments.length === 0 &&
        uploadQueue.length === 0 && (
          <SuggestedActions
            chatId={chatId}
            selectedVisibilityType={selectedVisibilityType}
            sendMessage={sendMessage}
          />
        )}

      <input
        accept={
          hasVisionSupport || !hasStrictCaps
            ? "image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/markdown,text/csv,application/json"
            : ""
        }
        className="pointer-events-none fixed -top-4 -left-4 size-0.5 opacity-0"
        disabled={!hasVisionSupport && hasStrictCaps}
        multiple
        onChange={handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />

      <div className="relative">
        {slashOpen ? (
          <SlashCommandMenu
            context={{ isFree, isHome: isNewChatInput, mode: "chat" }}
            customCommands={customSlashCommands}
            id={slashMenuId}
            onClose={handleSlashClose}
            onSelect={handleSlashSelect}
            query={slashQuery}
            selectedIndex={slashIndex}
            supportsTools={supportsTools}
          />
        ) : null}
        {mentionOpen ? (
          <MentionMenu
            agents={userAgents}
            customCommands={customMentionCommands}
            id={mentionMenuId}
            isLoadingProjects={isProjectsLoading}
            mcpServers={userMcpServers}
            memoryAtLimit={memoryAtLimit}
            memoryCount={memoryCount}
            memoryLimit={memoryLimit}
            onClose={handleMentionClose}
            onSelect={handleMentionSelect}
            plugins={installedPlugins}
            projects={projects}
            query={mentionQuery}
            selectedIndex={mentionIndex}
            skills={userSkills}
            supportsTools={supportsTools}
          />
        ) : null}
      </div>

      {!supportsTools && <NoToolsWarning />}

      <PromptInput
        className={cn(
          composerShellChildClass,
          "[&>div]:p-2 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:ring-0 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:border-border/70 [&>div]:has-[[data-slot=input-group-control]:focus-visible]:outline-none"
        )}
        data-onboarding="chat-input"
        onSubmit={handlePromptSubmit}
      >
        {(attachments.length > 0 ||
          uploadQueue.length > 0 ||
          uploadFailures.length > 0) && (
          <div
            className="flex w-full self-start flex-row gap-2 overflow-x-auto px-4 pt-3 no-scrollbar"
            data-testid="attachments-preview"
          >
            {attachments.map((attachment) => (
              <AttachmentPreviewItem
                attachment={attachment}
                fileInputRef={fileInputRef}
                key={attachment.url}
                setAttachments={setAttachments}
              />
            ))}

            {uploadQueue.map((filename) => (
              <PreviewAttachment
                attachment={{
                  contentType: "",
                  name: filename,
                  url: "",
                }}
                isUploading={true}
                key={filename}
              />
            ))}

            {/* Échecs d'envoi : le fichier reste visible avec sa cause
                (issue #47) — jamais retiré comme s'il l'avait été exprès. */}
            {uploadFailures.map((failure) => (
              <PreviewAttachment
                attachment={{ contentType: "", name: failure.name, url: "" }}
                errorMessage={failure.message}
                key={`echec-${failure.name}`}
                onRemove={() => dismissUploadFailure(failure.name)}
              />
            ))}
          </div>
        )}

        {pendingTools.length > 0 ? (
          <PendingToolsChips
            clearPendingTools={clearPendingTools}
            input={input}
            pendingTools={pendingTools}
            setInput={setInput}
            togglePendingTool={togglePendingTool}
            userMcpServers={userMcpServers}
            variant="icons"
          />
        ) : null}

        {/* Détection de mentions pour n'activer le calque transparent que si nécessaire */}
        {(() => {
          const hasMention = Boolean(input && /@[\p{L}\p{N}_-]/u.test(input));
          const topPaddingClass =
            pendingTools.length > 0 ||
            attachments.length > 0 ||
            uploadQueue.length > 0
              ? "pt-1.5"
              : "pt-3.5";

          return (
            <div className="relative w-full">
              {hasMention ? (
                <div
                  aria-hidden="true"
                  className={cn(
                    "pointer-events-none absolute inset-0 overflow-hidden min-h-[52px] max-h-36 px-4 pb-1.5 text-[15px] leading-relaxed tracking-normal whitespace-pre-wrap break-words text-foreground select-none font-sans box-border border-0 m-0",
                    topPaddingClass
                  )}
                  ref={overlayRef}
                >
                  {renderHighlightedMentions(
                    input.endsWith("\n") ? `${input}\u200b` : input,
                    userMcpServers,
                    userSkills,
                    userAgents,
                    installedPlugins
                  )}
                </div>
              ) : null}
              <PromptInputTextarea
                aria-label={
                  editingMessage ? "Modifier votre message" : "Message à mAI"
                }
                className={cn(
                  "min-h-[52px] max-h-36 text-[15px] leading-relaxed tracking-normal px-4 pb-1.5 outline-none focus-visible:outline-none placeholder:text-muted-foreground/60 resize-none relative z-10 font-sans no-scrollbar box-border border-0 m-0",
                  topPaddingClass,
                  hasMention
                    ? "bg-transparent text-transparent caret-foreground selection:bg-info/30 selection:text-transparent"
                    : "text-foreground caret-foreground"
                )}
                data-testid="multimodal-input"
                {...textareaProps}
                onBlur={handleTextareaBlur}
                onKeyDown={handleTextareaKeyDown}
                onScroll={(e) => {
                  if (overlayRef.current) {
                    overlayRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                placeholder={
                  editingMessage
                    ? "Modifier votre message..."
                    : "Poser une question"
                }
                ref={textareaRef}
                value={input}
              />
            </div>
          );
        })()}
        <PromptInputFooter className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1 pt-0">
          <div className="flex min-w-0 items-center gap-1">
            <PlusMenuButton
              fileInputRef={fileInputRef}
              memoryAtLimit={memoryAtLimit}
              onOpenCloudPicker={() => setCloudPickerOpen(true)}
              selectedModelId={selectedModelId}
              status={status}
              supportsTools={supportsTools}
            />
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1 sm:shrink-0 sm:flex-nowrap">
            <AgentSelectorCompact />
            <ModelSelectorCompact
              fallbackModels={chatModels}
              focusInputAfterSelect
              onModelChange={onModelChange}
              selectedModelId={selectedModelId}
            />
            <VoiceRecorderButton
              input={input}
              setInput={setInput}
              textareaRef={textareaRef}
            />
            <ChatVoiceButton
              chatId={chatId}
              disabled={isQuotaExhausted}
              selectedModelId={selectedModelId}
            />
            {status === "submitted" || status === "streaming" ? (
              <StopButton setMessages={setMessages} stop={stop} />
            ) : (
              <ComposerSendButton
                canSend={Boolean(
                  input.trim() || attachments.length > 0 || quotedMessage
                )}
                loading={uploadQueue.length > 0}
                quotaExhausted={isQuotaExhausted}
                sendLabel="Envoyer le message"
                sendTestId="send-button"
                sendTitle={
                  isQuotaExhausted
                    ? "Quota hebdomadaire mAI atteint"
                    : "Envoyer le message"
                }
                stopLabel="Arrêter la génération"
                type="submit"
              />
            )}
          </div>
        </PromptInputFooter>
      </PromptInput>

      <CloudFilePickerDialog
        onOpenChange={setCloudPickerOpen}
        onSelectAttachments={handleCloudAttachments}
        open={cloudPickerOpen}
      />

      <SkillParamsDialog
        onOpenChange={setSkillParamsDialogOpen}
        onSubmit={handleSkillParamsSubmit}
        open={skillParamsDialogOpen}
        skill={activeSkill}
      />

      <QuizConfigDialog
        isOpen={quizDialogOpen}
        onClose={() => setQuizDialogOpen(false)}
      />
    </div>
  );
}

export const MultimodalInput = memo(
  PureMultimodalInput,
  (prevProps, nextProps) => {
    if (prevProps.input !== nextProps.input) {
      return false;
    }
    if (prevProps.status !== nextProps.status) {
      return false;
    }
    if (!equal(prevProps.attachments, nextProps.attachments)) {
      return false;
    }
    if (prevProps.selectedVisibilityType !== nextProps.selectedVisibilityType) {
      return false;
    }
    if (prevProps.selectedModelId !== nextProps.selectedModelId) {
      return false;
    }
    if (prevProps.editingMessage !== nextProps.editingMessage) {
      return false;
    }
    if (prevProps.isLoading !== nextProps.isLoading) {
      return false;
    }
    if (prevProps.messages.length !== nextProps.messages.length) {
      return false;
    }

    return true;
  }
);
