import { convertToModelMessages, type ModelMessage } from "ai";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { DEFAULT_CHAT_MODEL, getModelCapabilities } from "@/lib/ai/models";
import type { RequestHints } from "@/lib/ai/prompts";
import type { ChatAuth } from "@/lib/chat/auth";
import {
  buildChatContextSnapshot,
  compactChatContext,
  getChatContextSummary,
  isCompactionSummaryUsable,
} from "@/lib/chat/compaction";
import { deriveInitialChatTitle } from "@/lib/chat/initial-title";
import { buildProjectFilesPromptBlock } from "@/lib/chat/project-files";
import { buildProjectPagesPromptBlock } from "@/lib/chat/project-pages-context";
import { assertChatUnlocked } from "@/lib/chat/security";
import { intersecterFiltres, prepareSkillContext } from "@/lib/chat/skills";
import { getUserApiKey } from "@/lib/db/api-keys";
import {
  getAgentById,
  getChatById,
  getMessagesByChatId,
  getProjectFilesForInjection,
  getProjectPagesForInjection,
  getSkillById,
  getUserModelPreferences,
  saveChat,
  saveMessages,
  updateChatProjectById,
} from "@/lib/db/queries";
import type { Chat, DBMessage } from "@/lib/db/schema";
import { ChatbotError } from "@/lib/errors";
import { resolveRequestGeolocation } from "@/lib/net/geolocation";
import { getProjectAccess } from "@/lib/projects/access";
import { canAddChatToProject } from "@/lib/projects/permissions";
import type { ChatMessage } from "@/lib/types";
import { convertToUIMessages, getTextFromMessage } from "@/lib/utils";

export type ChatRequestBodyShape = {
  id: string;
  message: ChatMessage | null;
  messages: ChatMessage[] | null;
  agentId: string | null;
  selectedAgentId: string | null;
  selectedChatModel: string;
  selectedChatMode?: string | null;
  selectedVisibilityType: "public" | "private";
  projectId?: string | null;
  mcpServerIds?: string[];
  skillId?: string | null;
  skillParams?: Record<string, string> | null;
  pendingPrompt?: { commandId?: string; text: string } | null;
  tags?: string[];
  customInstructions?: string;
  reasoningLevel?: string | null;
  temperatureOverride?: number | null;
  enabledTools?: string[];
  isGhostMode: boolean;
  // Mode de la conversation créée : « chat » (défaut), « agent » ou « plan ».
  mode?: "chat" | "agent" | "plan";
  persistIncomingMessage?: boolean;
  // Historique complet de la session en mode Fantôme. Rien n'étant persisté en
  // mode Fantôme, la base reste vide : c'est le client qui renvoie la session
  // en mémoire, à chaque tour, pour que le modèle garde le contexte sans qu'une
  // seule ligne Fantôme n'entre dans l'historique permanent.
  ghostHistory?: SessionHistoryMessage[] | null;
  // Régénération (mode truncate) : la nouvelle réponse remplace tout ce qui
  // suit ce message repère. La suppression en base est différée tant que la
  // nouvelle réponse n'est pas persistée (issue #46).
  truncateAfterMessageId?: string | null;
  /** Variante de régénération : réponse standard, plus courte ou plus longue. */
  regenerateVariant?: "default" | "shorter" | "longer" | null;
  /** Permet à la route Agent de gérer elle-même la compaction sans double injection. */
  skipContextCompaction?: boolean;
  /** Appel vocal temps réel isolé (titre dédié dans l'historique). */
  voiceMode?: boolean;
  /** Libellé d'origine affiché dans le titre d'appel vocal (ex. « May »). */
  voiceLabel?: string | null;
};

// Message brut d'une session Fantôme, tel que validé par le schéma de la
// route : les parts sont libres (texte, fichier, outil), l'id est celui du
// client.
export type SessionHistoryMessage = {
  id: string;
  parts: unknown[];
  role: "assistant" | "system" | "user";
};

export type ChatRequestContext = {
  // Requête brute
  id: string;
  message: ChatMessage | null;
  messages: ChatMessage[] | null;
  selectedChatMode?: string | null;
  selectedVisibilityType: "public" | "private";
  projectId?: string | null;
  tags?: string[];
  customInstructions?: string;
  temperatureOverride?: number | null;
  isGhostMode: boolean;

  // Auth (lib/chat/auth)
  sessionToken: string;
  maiUser: ChatAuth["maiUser"];
  userId: string;
  userEmail: string;
  isFreeUser: boolean;

  // Résolutions projet / skill / agent / modèle
  chat: Chat | null;
  effectiveProjectId: string | null | undefined;
  effectiveSkillId: string | null;
  effectiveAgentId: string | null;
  skillInstructions: string | null;
  skillTools: string[];
  skillMcpServerIds: string[];
  skillMcpToolFilter: Record<string, string[] | null> | null;
  agentInstructions: string | null;
  agentSkillIds: string[];
  agentSkillInstructions: string[];
  agentMcpServerIds: string[];
  agentTemperature: number | null;
  agentTopP: number | null;
  agentMaxTokens: number | null;
  chatModel: string;

  // Flux
  isToolApprovalFlow: boolean;
  userApiKey: string | null;
  shouldRenameAfterFirst: boolean;
  initialChatTitle: string | null;
  mode: "chat" | "agent" | "plan";
  firstUserMessageForTitle: ChatMessage | null;
  uiMessages: ChatMessage[];
  requestHints: RequestHints;
  modelMessages: ModelMessage[];

  // Préférences utilisateur (user_preferences, fallback users pendant migration)
  userCustomInstructions: string | null;
  userCustomEnabled: boolean;
  userDefaultTemp: number | null;
  userDefaultTopP: number | null;
  reasoningLevel: string | null;

  // Régénération (mode truncate) : repère de remplacement différé.
  truncateAfterMessageId: string | null;
  regenerateVariant: "default" | "shorter" | "longer" | null;

  // Overrides au niveau chat
  chatCustomInstructions: string | null;
  chatTempOverride: number | null;

  // Extraits pour prompt.ts
  projectCustomInstructions: string | null;
  projectFilesPromptBlock: string | null;
  projectPagesPromptBlock: string | null;
  enabledTools?: string[];
  pendingPrompt?: { commandId?: string; text: string } | null;
};

export async function buildChatContext(
  request: Request,
  auth: ChatAuth,
  body: ChatRequestBodyShape
): Promise<ChatRequestContext> {
  const {
    id,
    message,
    messages,
    selectedChatMode,
    selectedVisibilityType,
    projectId: projectIdInput,
    skillId,
    skillParams,
    tags,
    customInstructions,
    temperatureOverride,
    ghostHistory,
    isGhostMode,
    mode,
    truncateAfterMessageId,
    regenerateVariant,
    voiceMode,
    voiceLabel,
  } = body;
  const { maiUser, sessionToken, userId, isFreeUser } = auth;

  // projectId est réassignable : un projet périmé côté client est neutralisé
  // (voir plus bas) au lieu de faire échouer toute la requête.
  let projectId: string | null | undefined = projectIdInput;

  const chat = await getChatById({ id });
  // Une conversation sécurisée ne doit jamais alimenter le modèle (Chat ou
  // Agent) sans avoir été déverrouillée dans la session courante : la lecture
  // des messages passe par le même contrôle que /api/messages.
  if (chat) {
    await assertChatUnlocked({ chatId: chat.id, userId });
  }
  // Borne d'accès au projet rattaché à la conversation : un chat stocké avec
  // un projet supprimé ou transféré ne doit pas faire échouer la requête — le
  // contexte projet est simplement neutralisé (garde stricte conservée pour la
  // création et le déplacement explicites plus bas).
  const effectiveProjectId = (chat as any)?.projectId || projectId;
  let projectCustomInstructions: string | null = null;
  let projectDefaultModel: string | null = null;

  if (effectiveProjectId) {
    try {
      const access = await getProjectAccess({
        projectId: effectiveProjectId,
        userEmail: maiUser.email,
        userId,
      });
      if (access) {
        if (access.project.customInstructions) {
          projectCustomInstructions = access.project.customInstructions;
        }
        if (access.project.defaultModel) {
          projectDefaultModel = access.project.defaultModel;
        }
      } else {
        console.warn(
          `[chat-access] project_context_unavailable mode=${mode ?? "chat"} action=skip_project_context`
        );
        projectId = null;
      }
    } catch (error: unknown) {
      console.error(
        "[chat:context] Impossible de charger les métadonnées du projet :",
        error
      );
      projectId = null;
    }
  }

  // Les Skills et serveurs MCP associés sont ouverts à tous les forfaits.
  // La préparation elle-même est dans `lib/chat/skills.ts` : c'est une
  // fonction NEUTRE, réutilisée telle quelle par un autre chat, qui n'a ni
  // table Chat ni table Message à écrire.
  const effectiveSkillId =
    skillId === undefined ? ((chat as any)?.skillId ?? null) : skillId;
  const prepare = await prepareSkillContext({
    isFreeUser,
    skillId: effectiveSkillId,
    skillParams,
    userId,
  });
  const skillInstructions: string | null = prepare.skillId
    ? prepare.instructions
    : null;
  let skillTools: string[] = prepare.skillId ? prepare.tools : [];
  let skillMcpServerIds: string[] = prepare.skillId ? prepare.mcpServerIds : [];
  let skillMcpToolFilter: Record<string, string[] | null> | null =
    prepare.skillId ? prepare.mcpToolFilter : null;
  const skillParameterError: string | null = prepare.parameterError;

  if (skillParameterError) {
    throw new ChatbotError("bad_request:api", skillParameterError);
  }

  // Agent remplace Mode IA — agentId envoyé par use-active-chat (cookie + DB)
  const agentIdFromBody: string | null = isFreeUser
    ? null
    : (body.agentId ?? body.selectedAgentId ?? null);
  // Le modèle demandé vient du sélecteur client, déjà filtré par le catalogue
  // du forfait (/api/models → /v1/models filtré par le backend mAI). L'écraser
  // pour les comptes Free par DEFAULT_CHAT_MODEL (payant) provoquait un refus
  // backend model_access_denied — le bug « erreur 400/erreur inconnue » du Chat
  // Free. Le backend mAI reste l'autorité finale : un modèle hors forfait est
  // refusé explicitement par lui.
  const chatModelFromAgent: string | null = body.selectedChatModel || null;
  // Si un agent est actif, son modèle par défaut prime (global cookie déjà mis à jour côté client)
  let agentInstructions: string | null = null;
  let agentDefaultModel: string | null = null;
  let agentSkillIds: string[] = [];
  let agentSkillInstructions: string[] = [];
  let loadedAgentSkills: NonNullable<
    Awaited<ReturnType<typeof getSkillById>>
  >[] = [];
  let agentMcpServerIds: string[] = [];
  let agentTemperature: number | null = null;
  let agentTopP: number | null = null;
  let agentMaxTokens: number | null = null;
  const effectiveAgentId = isFreeUser
    ? null
    : (chat as any)?.agentId || agentIdFromBody || null;
  if (effectiveAgentId) {
    try {
      const ag = await getAgentById({ id: effectiveAgentId, userId });
      if (ag) {
        agentInstructions = ag.instructions || null;
        agentDefaultModel = ag.defaultModelId || null;
        agentTemperature = (ag as any).temperature ?? null;
        agentTopP = (ag as any).topP ?? null;
        agentMaxTokens = (ag as any).maxTokens ?? null;
        if (Array.isArray(ag.skillIds)) {
          agentSkillIds = ag.skillIds.filter(
            (skillId): skillId is string => typeof skillId === "string"
          );
          const skills = await Promise.all(
            agentSkillIds.map((skillId) =>
              getSkillById({ id: skillId, userId }).catch(() => null)
            )
          );
          loadedAgentSkills = skills.filter(
            (skill): skill is NonNullable<typeof skill> =>
              skill !== null && skill.isEnabled !== false
          );
          agentSkillInstructions = loadedAgentSkills
            .map((skill) => skill.instructions?.trim())
            .filter((instructions): instructions is string =>
              Boolean(instructions)
            );
        }
        if (Array.isArray(ag.mcpServerIds)) {
          agentMcpServerIds = ag.mcpServerIds.filter(
            (serverId): serverId is string => typeof serverId === "string"
          );
        }
      }
    } catch (error: unknown) {
      console.error(
        "[chat:context] Impossible de charger les outils de l'agent :",
        error
      );
    }
  }
  if (loadedAgentSkills.length > 0) {
    try {
      const selectedAgentSkills = loadedAgentSkills;
      const filtresAgent: (Record<string, string[] | null> | null)[] = [];
      for (const agentSkill of selectedAgentSkills) {
        if (Array.isArray(agentSkill.tools)) {
          skillTools = Array.from(
            new Set([...skillTools, ...(agentSkill.tools as string[])])
          );
        }
        if (Array.isArray(agentSkill.mcpServerIds)) {
          skillMcpServerIds = Array.from(
            new Set([
              ...skillMcpServerIds,
              ...(agentSkill.mcpServerIds as string[]),
            ])
          );
        }
        filtresAgent.push(
          agentSkill.mcpToolFilter &&
            typeof agentSkill.mcpToolFilter === "object"
            ? (agentSkill.mcpToolFilter as Record<string, string[] | null>)
            : null
        );
      }
      // Les filtres d'outils de plusieurs Skills se COMPOSENT par
      // intersection, jamais par `...spread` : un spread laisserait le dernier
      // Skill du tableau écraser la restriction des précédents et
      // RÉÉLARGIRAIT la surface d'outils. Ici, l'intersection ne peut que la
      // rétrécir.
      skillMcpToolFilter = intersecterFiltres([
        skillMcpToolFilter,
        ...filtresAgent,
      ]);
    } catch (error: unknown) {
      console.error(
        "[chat:context] Échec de l'intersection des filtres d'outils MCP (fail-closed) :",
        error
      );
      skillMcpToolFilter = null;
    }
  }

  const chatModel =
    chatModelFromAgent ||
    agentDefaultModel ||
    projectDefaultModel ||
    DEFAULT_CHAT_MODEL;
  const isToolApprovalFlow = Boolean(messages);

  // Règle: bloquer l'envoi de fichiers si le modèle ne supporte pas vision/file
  if (message?.parts) {
    const hasFilePart = message.parts.some((p: any) => p.type === "file");
    if (hasFilePart) {
      const caps = getModelCapabilities(chatModel);
      if (!caps.vision) {
        throw new ChatbotError(
          "bad_request:api",
          "Ce modèle ne prend pas en charge les fichiers/images. Changez de modèle ou retirez les pièces jointes."
        );
      }
    }
  }

  // Récupérer la clé API Neon du compte
  const userApiKey = maiUser.id ? await getUserApiKey(maiUser.id) : null;

  let messagesFromDb: DBMessage[] = [];
  let shouldRenameAfterFirst = false;
  let initialChatTitle: string | null = null;
  let firstUserMessageForTitle: ChatMessage | null = null;

  if (chat) {
    // Identité canonique : chat.userId peut avoir été enregistré avec l'id,
    // l'email ou le username (créations historiques). Le contrôle d'écriture
    // passe par la garde partagée chatOwnerMatches (lib/agent/channel.ts), en
    // cohérence avec le chemin de lecture (/api/messages).
    const ownerMatches = chatOwnerMatches({
      chatUserId: chat.userId,
      email: maiUser.email,
      userId,
      username: maiUser.username,
    });
    if (!ownerMatches) {
      // Journal structuré sans donnée sensible : variante d'identité et état,
      // pour distinguer une conversation étrangère d'un décalage d'identité.
      const ownerVariant =
        chat.userId === maiUser.email
          ? "email"
          : chat.userId === maiUser.username
            ? "username"
            : "other";
      console.warn(
        `[chat-access] chat_ownership_mismatch mode=${mode ?? "chat"} ownerVariant=${ownerVariant} canonicalIsEmail=${userId === maiUser.email}`
      );
      throw new ChatbotError("forbidden:chat");
    }
    // Le contexte envoyé au modèle est borné aux 200 derniers messages. Une
    // conversation très longue n'a pas besoin de rejouer tout son historique
    // à chaque tour : le chargement et la conversion de `parts` JSON coûtent
    // du CPU et de l'I/O pour des messages que le modèle ne lirait qu'en
    // partie. L'interface, elle, continue de tout charger pour l'affichage.
    messagesFromDb = await getMessagesByChatId({ id, limit: 200 });
    // Renommer seulement si c'est la première interaction : soit aucun message
    // en base, soit le seul message présent EST le message entrant — le cas
    // d'une régénération du premier tour, où le message utilisateur reste en
    // base (la suppression est différée, issue #46).
    const firstInteractionOnly =
      messagesFromDb.length === 0 ||
      (message?.role === "user" &&
        messagesFromDb.length === 1 &&
        messagesFromDb[0].id === message.id);
    if (
      !isGhostMode &&
      firstInteractionOnly &&
      message?.role === "user" &&
      chat.title === "Nouvelle discussion"
    ) {
      shouldRenameAfterFirst = true;
      firstUserMessageForTitle = message;
    }
  } else if (message?.role === "user" && !isGhostMode) {
    if (projectId) {
      // Le client ne fait pas autorité : un projectId périmé ou un rôle
      // lecteur (non autorisé à ajouter des discussions) est neutralisé.
      const access = await getProjectAccess({
        projectId,
        userEmail: maiUser.email,
        userId,
      }).catch(() => null);
      if (!access || !canAddChatToProject(access.role)) {
        console.warn(
          `[chat-access] project_not_found mode=${mode ?? "chat"} action=fallback_no_project`
        );
        projectId = null;
      }
    }
    const nowTime = new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
    const promptPreview = message ? getTextFromMessage(message) : "";
    const initialTitle = voiceMode
      ? voiceLabel?.trim()
        ? `Appel vocal · ${voiceLabel.trim().slice(0, 40)} · ${nowTime}`
        : `Appel vocal · ${nowTime}`
      : deriveInitialChatTitle(promptPreview, "Nouvelle discussion");

    await saveChat({
      agentId: effectiveAgentId ?? null,
      customInstructions: customInstructions ?? null,
      id,
      mode: mode ?? "chat",
      projectId: projectId ?? null,
      skillId: effectiveSkillId ?? null,
      tags: tags ?? [],
      temperatureOverride: temperatureOverride ?? null,
      title: initialTitle,
      userId,
      visibility: selectedVisibilityType,
    });
    initialChatTitle = initialTitle;
    shouldRenameAfterFirst = !voiceMode;
    firstUserMessageForTitle = voiceMode ? null : message;
  } else if (chat && projectId !== undefined && !isGhostMode) {
    // Update project association on existing chat if explicitly passed
    try {
      await updateChatProjectById({
        chatId: id,
        email: maiUser.email,
        projectId: projectId ?? null,
        userId,
      });
    } catch (error: unknown) {
      console.error(
        "[chat:context] Échec de la mise à jour du projet pour la discussion :",
        error
      );
    }
  }

  let uiMessages: ChatMessage[];

  if (isGhostMode) {
    // Session éphémère : rien n'est lu ni écrit en base. L'historique de la
    // session voyage dans la requête (ghostHistory, à défaut messages pour les
    // continuations d'approbation d'outils) et il est reconstruit ici SANS être
    // persisté. C'est ce qui garde le contexte entre deux tours Fantôme sans
    // laisser de trace dans l'historique permanent ni dans les statistiques du
    // compte.
    const rawSession: { id: string; parts: unknown[]; role: string }[] =
      ghostHistory ?? messages ?? [];
    const sessionMessages: ChatMessage[] = rawSession.map((entry) => ({
      id: entry.id,
      parts: entry.parts as ChatMessage["parts"],
      role: entry.role as ChatMessage["role"],
    }));
    uiMessages =
      message && !sessionMessages.some((entry) => entry.id === message.id)
        ? [...sessionMessages, message as ChatMessage]
        : sessionMessages;
  } else if (isToolApprovalFlow && messages) {
    const dbMessages = convertToUIMessages(messagesFromDb);
    const toolUpdates = new Map(
      messages.flatMap(
        (m) =>
          m.parts
            ?.filter(
              (p: Record<string, unknown>) =>
                p.state === "approval-responded" ||
                p.state === "output-denied" ||
                p.state === "output-available"
            )
            .map((p: Record<string, unknown>) => [
              String(p.toolCallId ?? ""),
              p,
            ]) ?? []
      )
    );
    uiMessages = dbMessages.map((msg) => ({
      ...msg,
      parts: msg.parts.map((part) => {
        if ("toolCallId" in part && toolUpdates.has(String(part.toolCallId))) {
          return { ...part, ...toolUpdates.get(String(part.toolCallId)) };
        }
        return part;
      }),
    })) as ChatMessage[];
  } else {
    const dbMessages = convertToUIMessages(messagesFromDb);
    const targetId = truncateAfterMessageId ?? null;
    const targetIndex =
      targetId === null
        ? -1
        : dbMessages.findIndex((entry) => entry.id === targetId);
    if (targetIndex >= 0) {
      // Régénération (mode truncate) : la conversation s'arrête au message
      // régénéré. L'ancienne réponse et ce qui suit seront remplacés par la
      // nouvelle génération : ils ne doivent pas nourrir le modèle, et le
      // message entrant (le repère) est déjà dans la liste — pas de doublon.
      uiMessages = dbMessages.slice(0, targetIndex + 1);
    } else {
      const incomingAlreadyStored =
        message !== null &&
        dbMessages.some((entry) => entry.id === (message as ChatMessage).id);
      // Un message entrant déjà présent en base (régénération, rejeu réseau)
      // n'est pas ré-écrit : il garde sa ligne et sa date d'origine, seul son
      // contenu courant remplace l'entrée de contexte.
      uiMessages = incomingAlreadyStored
        ? dbMessages.map((entry) =>
            entry.id === (message as ChatMessage).id
              ? (message as ChatMessage)
              : entry
          )
        : [...dbMessages, message as ChatMessage];
    }
  }

  const { longitude, latitude, city, country } =
    resolveRequestGeolocation(request);

  const requestHints: RequestHints = {
    city,
    country,
    latitude,
    longitude,
  };

  if (
    message?.role === "user" &&
    !isGhostMode &&
    body.persistIncomingMessage !== false &&
    // Régénération ou rejeu : la ligne existe déjà, la ré-insérer lèverait une
    // clé primaire dupliquée (Message_v2.id) — l'exception observée sur le
    // chemin de régénération, mappée en `bad_request:database` (HTTP 500).
    !messagesFromDb.some((stored) => stored.id === message.id)
  ) {
    await saveMessages({
      messages: [
        {
          attachments: [],
          chatId: id,
          createdAt: new Date(),
          id: message.id,
          parts: message.parts,
          role: "user",
        },
      ],
    });
  }

  let effectiveUiMessages = uiMessages;
  let contextSummaryBlock: string | null = null;
  if (!isGhostMode && chat && !body.skipContextCompaction) {
    const isRegenerating = Boolean(truncateAfterMessageId);
    // Ne pas auto-compacter pendant une régénération : cela figerait
    // l'ancienne réponse sur le point d'être supprimée.
    if (!isRegenerating) {
      const snapshot = await buildChatContextSnapshot({
        chatId: id,
        modelId: chatModel,
        userId,
      }).catch(() => null);
      if (snapshot?.shouldAutoCompact) {
        await compactChatContext({
          chatId: id,
          mode:
            chat.mode === "agent"
              ? "agent"
              : chat.mode === "plan"
                ? "plan"
                : "chat",
          modelId: chatModel,
          sessionToken,
          userId,
        }).catch(() => null);
      }
    }

    const summaryRow = await getChatContextSummary({
      chatId: id,
      userId,
    }).catch(() => null);
    if (isCompactionSummaryUsable(summaryRow) && summaryRow) {
      const summaryCutoff = summaryRow.lastMessageAt?.getTime() ?? null;
      const targetDbRow = truncateAfterMessageId
        ? (messagesFromDb.find((row) => row.id === truncateAfterMessageId) ??
          null)
        : null;
      const summaryCoversTarget =
        summaryCutoff !== null &&
        targetDbRow !== null &&
        summaryCutoff >= targetDbRow.createdAt.getTime();

      if (!summaryCoversTarget) {
        if (summaryCutoff === null) {
          contextSummaryBlock = `Résumé compacté des échanges précédents (conservés dans l'interface) :\n${summaryRow.summary.trim()}`;
        } else {
          const afterCutoff = uiMessages.filter((entry) => {
            const dbMatch = messagesFromDb.find((row) => row.id === entry.id);
            if (!dbMatch) return true;
            return dbMatch.createdAt.getTime() > summaryCutoff;
          });
          // Ne jamais injecter à la fois le résumé ET l'historique complet
          // déjà couvert par ce résumé.
          if (afterCutoff.length > 0) {
            contextSummaryBlock = `Résumé compacté des échanges précédents (conservés dans l'interface) :\n${summaryRow.summary.trim()}`;
            effectiveUiMessages = afterCutoff;
          }
        }
      }
    }
  }

  // A2 (défense en profondeur) : si un échec partiel antérieur a laissé deux
  // réponses assistant consécutives (issue #46), ne transmettre que la
  // première (tour valide) au modèle.
  if (!isToolApprovalFlow && effectiveUiMessages.length > 1) {
    const deduped: ChatMessage[] = [];
    for (const entry of effectiveUiMessages) {
      const prev = deduped.at(-1);
      if (entry.role === "assistant" && prev?.role === "assistant") {
        continue;
      }
      deduped.push(entry);
    }
    effectiveUiMessages = deduped;
  }

  const convertedMessages = await convertToModelMessages(effectiveUiMessages);
  const modelMessages: ModelMessage[] = contextSummaryBlock
    ? [{ content: contextSummaryBlock, role: "system" }, ...convertedMessages]
    : convertedMessages;

  // Fichiers et Pages du projet : manifest + textes extraits / Markdown sous
  // budget, filtrés par les capacités du modèle. L'accès passe par la garde
  // centralisée (owner, editor ou viewer).
  let projectFilesPromptBlock: string | null = null;
  let projectPagesPromptBlock: string | null = null;
  if (effectiveProjectId) {
    try {
      const access = await getProjectAccess({
        projectId: effectiveProjectId,
        userEmail: maiUser.email,
        userId,
      });
      if (access) {
        const [projectFiles, projectPages] = await Promise.all([
          getProjectFilesForInjection({ projectId: effectiveProjectId }),
          getProjectPagesForInjection({ projectId: effectiveProjectId }).catch(
            () => []
          ),
        ]);
        projectFilesPromptBlock = buildProjectFilesPromptBlock({
          caps: getModelCapabilities(chatModel),
          files: projectFiles,
        });
        projectPagesPromptBlock = buildProjectPagesPromptBlock({
          pages: projectPages,
        });
      }
    } catch (error: unknown) {
      console.error(
        "[chat:context] Échec lors de la préparation des fichiers et pages du projet :",
        error
      );
    }
  }

  // Récupérer custom instructions utilisateur + chat
  const userPrefs = await getUserModelPreferences(userId);

  // Chat-level overrides (persisted in Chat table)
  const chatCustomInstructions =
    (chat as any)?.customInstructions ?? customInstructions ?? null;
  const chatTempOverride =
    (chat as any)?.temperatureOverride ?? temperatureOverride ?? null;

  return {
    agentInstructions,
    agentMaxTokens,
    agentMcpServerIds,
    agentSkillIds,
    agentSkillInstructions,
    agentTemperature,
    agentTopP,

    chat,

    chatCustomInstructions,
    chatModel,
    chatTempOverride,
    customInstructions,
    effectiveAgentId,
    effectiveProjectId,
    effectiveSkillId,
    enabledTools: body.enabledTools,
    firstUserMessageForTitle,
    id,
    initialChatTitle,
    isFreeUser,
    isGhostMode,
    mode: mode ?? "chat",

    isToolApprovalFlow,
    maiUser,
    message,
    messages,
    modelMessages,
    pendingPrompt: body.pendingPrompt,

    projectCustomInstructions,
    projectFilesPromptBlock,
    projectId,
    projectPagesPromptBlock,
    reasoningLevel:
      (body.reasoningLevel as string | null | undefined) ??
      userPrefs.reasoningLevel ??
      null,
    requestHints,
    selectedChatMode,
    selectedVisibilityType,

    sessionToken,
    shouldRenameAfterFirst,
    skillInstructions,
    skillMcpServerIds,
    skillMcpToolFilter,
    skillTools,
    tags,
    temperatureOverride,
    truncateAfterMessageId: truncateAfterMessageId ?? null,
    regenerateVariant: regenerateVariant ?? null,
    uiMessages,
    userApiKey,
    userCustomEnabled: userPrefs.customInstructionsEnabled,

    userCustomInstructions: userPrefs.customInstructions,
    userDefaultTemp: userPrefs.defaultTemperature,
    userDefaultTopP: userPrefs.defaultTopP,
    userEmail: maiUser.email,
    userId,
  };
}
