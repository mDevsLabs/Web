import { chatOwnerMatches } from "@/lib/agent/channel";
import { resolveModelMaxOutput } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { createReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import {
  getModelCapabilitiesFor,
  isModelAllowedForTier,
  resolveReasoningEffort,
} from "@/lib/ai/registry";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import { mergeToolHints } from "@/lib/ai/tools/hints";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiUser } from "@/lib/auth/session";
import {
  authenticateChatRequest,
  enforceChatRateLimit,
  enforceWeeklyTokenQuota,
} from "@/lib/chat/auth";
import { evaluateCompareBudget } from "@/lib/chat/compare";
import { buildChatContext } from "@/lib/chat/context";
import { loadMcpContext } from "@/lib/chat/mcp";
import { buildMemoryContext } from "@/lib/chat/memory";
import { buildPromptAddendum } from "@/lib/chat/prompt";
import { createChatStream, createChatStreamResponse } from "@/lib/chat/stream";
import { resolveActiveChatTools } from "@/lib/chat/tool-policy";
import { createChatTools } from "@/lib/chat/tools";
import {
  deleteChatById,
  getChatById,
  getPluginInstallationsByUserId,
  incrementCustomCommandUsage,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { signBlobPathForUser } from "@/lib/files/blob-access";
import { refreshBlobAttachmentUrls } from "@/lib/files/blob-path";
import { createIntegrationSecretResolver } from "@/lib/integrations/tokens";
import {
  getPluginManifest,
  getReadToolIdsForPluginIds,
} from "@/lib/plugins/core/catalog";
import {
  createPluginTools,
  getPluginSystemHints,
} from "@/lib/plugins/core/server";
import { customPluginChatTools } from "@/lib/plugins/core/user-plugin-tools";
import { buildPostRequestBodySchema, type PostRequestBody } from "./schema";

export const maxDuration = 300;

export async function POST(request: Request) {
  let requestBody: PostRequestBody;

  // Le rejet doit être traçable : un 400 silencieux (aucun log) rend le bug
  // indiscernable côté production — les logs backend ne voient jamais la
  // requête car elle meurt avant tout appel au modèle.
  try {
    const json: unknown = await request.json();
    // Le schéma dépend du forfait (limite de customInstructions) : la session
    // est donc résolue AVANT le parse. Elle l'est de toute façon un peu plus
    // bas pour l'envoi, et un échec d'authentification doit primer sur un
    // 400 de schéma.
    const schemaTier = (await getMaiUser())?.tier;
    const parsed = buildPostRequestBodySchema(schemaTier).safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
        .join("; ");
      console.error(`[chat-api] rejected guard=schema issues="${issues}"`);
      return new ChatbotError("bad_request:api").toResponse();
    }
    requestBody = parsed.data;
  } catch {
    console.error(
      "[chat-api] rejected guard=json_parse message=corps JSON illisible"
    );
    return new ChatbotError("bad_request:api").toResponse();
  }

  try {
    const body = requestBody as PostRequestBody & {
      projectId?: string | null;
      skillId?: string | null;
      skillParams?: Record<string, string> | null;
      pendingPrompt?: { commandId?: string; text: string } | null;
      tags?: string[];
      customInstructions?: string;
      temperatureOverride?: number | null;
      enabledTools?: string[];
      isGhostMode?: boolean;
      compareRole?: "primary" | "secondary";
      compareSecondaryModel?: string;
    };

    const { auth, error } = await authenticateChatRequest();

    if (error === "forbidden") {
      return new ChatbotError("forbidden:api").toResponse();
    }

    if (error === "unauthorized" || !auth) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    // 1. Vérification du quota hebdomadaire sur weekly_usage (S-01)
    const quotaResponse = await enforceWeeklyTokenQuota({
      resetAt: auth.maiUser.resetAt,
      tier: auth.maiUser.tier,
      tokensUsedHint: auth.maiUser.tokensUsed,
      userId: auth.userId,
    });
    if (quotaResponse) {
      return quotaResponse;
    }

    await enforceChatRateLimit(request, auth.userId);

    // Les URL signées des pièces jointes expirent après 10 minutes. Avant tout
    // envoi au fournisseur (y compris une régénération d'un ancien message),
    // on réémet une URL fraîche pour les blobs DU compte ; les URL étrangères
    // ou non-blob restent inchangées.
    const refreshedMessages = Array.isArray(body.messages)
      ? await refreshBlobAttachmentUrls(
          body.messages,
          auth.userId,
          (pathname) => signBlobPathForUser(pathname, auth.userId)
        )
      : null;

    // Lot I : la branche secondaire d'une comparaison de modèles suit
    // strictement le chemin fantôme (aucune persistance tant que l'utilisateur
    // ne choisit pas « Garder » ou « Garder les deux » via fork).
    const effectiveGhostMode =
      body.compareRole === "secondary" ? true : (body.isGhostMode ?? false);

    // 2. Résolution du contexte (chat, projet, skill, agent, mémoire utilisateur)
    const ctx = await buildChatContext(request, auth, {
      agentId: (body as any).agentId ?? null,
      customInstructions: body.customInstructions,
      enabledTools: body.enabledTools,
      ghostHistory: body.ghostHistory ?? null,
      id: body.id,
      isGhostMode: effectiveGhostMode,
      message: (body.message as any) ?? null,
      messages: (refreshedMessages as any) ?? null,
      pendingPrompt: body.pendingPrompt,
      projectId: body.projectId,
      reasoningLevel: body.reasoningLevel ?? null,
      selectedAgentId: (body as any).selectedAgentId ?? null,
      selectedChatMode: body.selectedChatMode,
      selectedChatModel: (body as any).selectedChatModel ?? "",
      selectedVisibilityType: body.selectedVisibilityType,
      skillId: body.skillId,
      skillParams: body.skillParams,
      tags: body.tags,
      temperatureOverride: body.temperatureOverride,
      truncateAfterMessageId: body.truncateAfterMessageId ?? null,
    });

    // 2 bis. Compteur d'usage des commandes personnalisées.
    //
    // `incrementCustomCommandUsage` existait mais n'était appelé nulle part :
    // le badge « N usage(s) » de l'écran de configuration restait à 0 pour
    // toutes les commandes, ce qui rendait le tri par popularité — et donc la
    // décision de conserver ou non une commande — impossible.
    //
    // Fire-and-forget : un compteur raté ne doit jamais faire échouer un envoi.
    // L'ajouter à la chaîne ajouterait une écriture sur le chemin critique, et
    // la requête avale déjà ses propres erreurs.
    if (body.pendingPrompt?.commandId) {
      void incrementCustomCommandUsage({
        id: body.pendingPrompt.commandId,
        userId: auth.userId,
      });
    }

    // 3. Mémoire, plugins et catalogue de modèles. Le catalogue est celui du
    // compte (fetchUserModels), le même que l'Agent : une heuristique sur le
    // nom classerait Flint « sans outils » alors que supported_parameters
    // contient `tools`. Un modèle absent du catalogue n'en reçoit pas.
    const [memoryCtx, pluginInstallations, models] = await Promise.all([
      buildMemoryContext({
        effectiveAgentId: ctx.effectiveAgentId,
        effectiveProjectId: ctx.effectiveProjectId ?? null,
        isGhostMode: ctx.isGhostMode,
        tier: ctx.maiUser.tier,
        userId: ctx.userId,
      }),
      ctx.isGhostMode
        ? Promise.resolve(
            [] as Awaited<ReturnType<typeof getPluginInstallationsByUserId>>
          )
        : getPluginInstallationsByUserId({ userId: ctx.userId }),
      fetchUserModels(ctx.maiUser),
    ]);
    const requestedCatalogModel = models.find(
      (candidate) =>
        candidate.id === ctx.chatModel ||
        candidate.id.toLowerCase() === ctx.chatModel.toLowerCase()
    );
    if (
      !isModelAllowedForTier(ctx.chatModel, ctx.maiUser.tier, {
        fournisseur: requestedCatalogModel?.fournisseur,
        isFree: requestedCatalogModel?.isFree,
      })
    ) {
      return errorResponse("model_access_denied", {
        message:
          "Ce modèle est réservé aux forfaits mAI Plus, Pro et Max. Passez à un forfait supérieur ou choisissez un modèle gratuit.",
      });
    }

    // Lot I : vérification pré-vol du double décompte et de l'éligibilité du
    // second modèle AVANT tout appel fournisseur.
    if (
      body.compareRole === "primary" &&
      typeof body.compareSecondaryModel === "string" &&
      body.compareSecondaryModel.trim().length > 0
    ) {
      const secondaryModelId = body.compareSecondaryModel.trim();
      const secondaryCatalogModel = models.find(
        (candidate) =>
          candidate.id === secondaryModelId ||
          candidate.id.toLowerCase() === secondaryModelId.toLowerCase()
      );
      const secondaryAllowed = isModelAllowedForTier(
        secondaryModelId,
        ctx.maiUser.tier,
        {
          fournisseur: secondaryCatalogModel?.fournisseur,
          isFree: secondaryCatalogModel?.isFree,
        }
      );
      const promptChars = JSON.stringify(
        body.message ?? body.messages ?? ""
      ).length;
      const compareDecision = evaluateCompareBudget({
        primaryModelAllowed: true,
        primaryModelId: ctx.chatModel,
        promptChars,
        secondaryModelAllowed: secondaryAllowed,
        secondaryModelId,
        tier: ctx.maiUser.tier,
        tokensUsed: auth.maiUser.tokensUsed ?? 0,
      });
      if (!compareDecision.allowed) {
        const status =
          compareDecision.reason === "model_not_allowed"
            ? 403
            : compareDecision.reason === "same_model"
              ? 400
              : 402;
        return Response.json(
          {
            canRunSingle: compareDecision.canRunSingle,
            code: compareDecision.reason,
            error: compareDecision.message,
            estimatedDoubleTokens: compareDecision.estimatedDoubleTokens,
            remainingTokens: compareDecision.remainingTokens,
            singleRunTokens: compareDecision.singleRunTokens,
          },
          { status }
        );
      }
    }
    const effectiveModelId = requestedCatalogModel?.id ?? ctx.chatModel;
    const modelCapabilities = getModelCapabilitiesFor(effectiveModelId, models);
    const toolsSupported = modelCapabilities.tools;
    const reasoningSupported = modelCapabilities.reasoning;
    const resolvedReasoning = resolveReasoningEffort({
      capabilities: modelCapabilities,
      preferred: ctx.reasoningLevel,
    });

    // 4. Plugins installés et activés pour l'utilisateur : seuls leurs outils
    // peuvent être instanciés, même si le client les mentionne.
    const enabledPluginIds = pluginInstallations.flatMap((installation) => {
      if (!installation.isEnabled) return [];
      const plugin = getPluginManifest(installation.pluginId);
      return plugin ? [plugin.id] : [];
    });
    // Le canal Chat ne sert que la LECTURE : annoncer au modèle un outil
    // d'écriture que `createPluginTools` n'instancie pas ici le ferait échouer
    // sur un outil inexistant.
    const installedPluginToolIds = getReadToolIdsForPluginIds(enabledPluginIds);

    // 5. Addendum de prompt (instructions, mémoire, outils, commande)
    const { effectiveAddendum, requestedTools, unavailableTools } =
      await buildPromptAddendum(ctx, {
        availablePluginToolIds: installedPluginToolIds,
      });
    if (unavailableTools.length > 0) {
      console.info(
        `[plugins] outils demandés indisponibles (plugin non installé/activé) : ${unavailableTools.join(", ")}`
      );
    }

    // 5. Température effective: chat override > agent > user default (plus de mode)
    const effectiveTemperature =
      ctx.chatTempOverride ??
      ctx.agentTemperature ??
      ctx.userDefaultTemp ??
      undefined;
    const effectiveTopP = ctx.agentTopP ?? ctx.userDefaultTopP ?? undefined;
    // Ne pas imposer un max_tokens démesuré (128k–384k) par défaut vers
    // OpenRouter : cela provoque des rejets 400 (dépassement modèle) ou 402
    // (crédits réservés d'avance). On n'envoie `maxOutputTokens` que lorsqu'un
    // bot/agent définit explicitement un plafond, borné à la limite réelle du modèle.
    const effectiveMaxTokens =
      ctx.agentMaxTokens !== null && ctx.agentMaxTokens !== undefined
        ? Math.min(
            ctx.agentMaxTokens,
            resolveModelMaxOutput(ctx.chatModel, models)
          )
        : undefined;

    // 6. Initialiser le modèle de langage mAI. Le collecteur est propre à la
    // requête : deux conversations concurrentes ne partagent jamais leur
    // raisonnement.
    const reasoningSink = createReasoningDetailsSink();
    let model: ReturnType<typeof getLanguageModel>;
    try {
      model = getLanguageModel(effectiveModelId, {
        apiKey: ctx.userApiKey,
        fournisseur: requestedCatalogModel?.fournisseur ?? null,
        reasoningSink,
        sessionToken: ctx.sessionToken,
        userId: ctx.maiUser.id,
      });
    } catch (providerError) {
      const msg =
        providerError instanceof Error
          ? providerError.message
          : "Fournisseur IA non configuré.";
      console.error(`[chat-api] provider_init_failed message="${msg}"`);
      return errorResponse("service_unavailable", {
        message: msg,
      });
    }

    // 6. Flux : MCP + outils + streamText (préparés à l'intérieur du stream)
    const stream = createChatStream({
      ctx,
      effectiveMaxTokens,
      effectiveTemperature,
      effectiveTopP,
      memoryContext: memoryCtx,
      model,
      prepareTools: async (dataStream) => {
        // Un modèle sans tool calling continue en texte. On n'instancie rien :
        // passer `tools` ferait refuser la requête par le fournisseur, et
        // omettre seulement `activeTools` enverrait tout le plateau.
        if (!toolsSupported) {
          if (requestedTools.length > 0) {
            console.info(
              `[chat-api] outils omis model=${ctx.chatModel} reason=capabilities.tools`
            );
          }
          return {
            announced: [],
            effectiveAddendum,
            tools: undefined,
            toolsSupported: false,
          };
        }

        const mcpCtx = await loadMcpContext({
          chatId: ctx.id,
          isToolApprovalFlow: ctx.isToolApprovalFlow,
          messages: ctx.messages as any,
          requestedTools,
          skillMcpServerIds: ctx.skillMcpServerIds,
          skillMcpToolFilter: ctx.skillMcpToolFilter,
          userId: ctx.userId,
        });

        const finalEffectiveAddendum = mcpCtx.mcpAddendum
          ? `${effectiveAddendum ? `${effectiveAddendum}\n\n` : ""}${mcpCtx.mcpAddendum}`
          : effectiveAddendum;

        const pluginTools = createPluginTools(
          {
            channel: "chat",
            chatModel: ctx.chatModel,
            dataStream,
            isGhostMode: ctx.isGhostMode,
            // Un plugin connecté lit le compte de l'utilisateur : sans
            // identité, `createPluginTools` l'écarte. En mode fantôme, aucun
            // plugin n'est installé de toute façon.
            secretResolver: ctx.isGhostMode
              ? undefined
              : createIntegrationSecretResolver({ userId: ctx.userId }),
            session: {
              token: ctx.sessionToken,
              user: ctx.isGhostMode
                ? null
                : { email: ctx.userEmail, id: ctx.userId },
            },
            userId: ctx.isGhostMode ? undefined : ctx.userId,
          },
          enabledPluginIds
        );

        const customPlugins = ctx.isGhostMode
          ? { addendum: "", ids: [] as string[], tools: {} }
          : await customPluginChatTools(ctx.userId);

        const tools = createChatTools(
          {
            // `chatId` n'est renseigné que si la conversation est déjà
            // persistée : une nouvelle conversation l'est quelques instants plus
            // tard, et un `ToolExecution` sans lien reste un `ToolExecution`
            // compté pour le bon compte.
            chatId: ctx.chat?.id ?? null,
            chatModel: ctx.chatModel,
            dataStream,
            effectiveAgentId: ctx.effectiveAgentId,
            isGhostMode: ctx.isGhostMode,
            maiUser: ctx.maiUser,
            memoryActive: memoryCtx.memoryActive,
            memoryAllowAdd: memoryCtx.memoryAllowAdd,
            memoryLimit: memoryCtx.memoryLimit,
            sessionToken: ctx.sessionToken,
            toolsSupported: true,
            userEmail: ctx.userEmail,
            userId: ctx.userId,
          },
          mcpCtx.mcpTools,
          { ...pluginTools, ...customPlugins.tools }
        );

        const announced = resolveActiveChatTools({
          customPluginIds: customPlugins.ids,
          eligibility: {
            hasSessionToken: ctx.sessionToken.trim().length > 0,
            isGhostMode: ctx.isGhostMode,
            memoryActive: memoryCtx.memoryActive,
            toolsSupported: true,
          },
          hints: mergeToolHints(getPluginSystemHints()),
          installedPluginToolIds,
          mcpEnabled: mcpCtx.hasMcpEnabled,
          mcpToolIds: mcpCtx.mcpToolKeys,
          requestedIds: requestedTools,
          tools,
        });

        return {
          announced,
          effectiveAddendum: [finalEffectiveAddendum, customPlugins.addendum]
            .filter(Boolean)
            .join("\n\n"),
          tools,
          toolsSupported: true,
        };
      },
      reasoningEffort: resolvedReasoning.effort,
      reasoningSink,
      reasoningSupported,
    });

    return createChatStreamResponse({
      chatId: ctx.id,
      isGhostMode: ctx.isGhostMode,
      stream,
    });
  } catch (error) {
    // ChatbotError est historiquement renvoyée sans aucun log : un échec DB
    // (bad_request:database) produisait donc un 400 muet impossible à
    // diagnostiquer. Tracer le code + message sans donnée sensible.
    if (error instanceof ChatbotError) {
      console.error(
        `[chat-api] rejected guard=chatbot_error code=${error.type}:${error.surface} message="${error.message}"`
      );
      if (error.surface === "database" || error.type === "offline") {
        return new ChatbotError("offline:chat", undefined, {
          apiCode: "upstream_error",
          messageOverride: MAI_SERVER_DIFFICULTIES_MESSAGE,
        }).toResponse();
      }
      return error.toResponse();
    }
    console.error(
      `[chat-api] rejected guard=unhandled chatId=${requestBody?.id ?? "inconnu"} errorName=${(error as Error)?.name ?? "Error"}`,
      error
    );
    return new ChatbotError("offline:chat", undefined, {
      apiCode: "upstream_error",
      messageOverride: MAI_SERVER_DIFFICULTIES_MESSAGE,
    }).toResponse();
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return new ChatbotError("bad_request:api").toResponse();
    }

    const session = await requireUser();
    if (!session) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }
    const { userId, user } = session;

    const chat = await getChatById({ id });
    if (!chat) {
      // Idempotence : si la conversation a déjà été supprimée, renvoyer 200
      return Response.json({ id, success: true }, { status: 200 });
    }

    // Le verrou `CHAT_OWNER_LEGACY_MATCH` doit faire autorité jusqu'au bout :
    // toute clause ajoutée ici rouvrirait la suppression d'une conversation
    // héritée par collision ou réutilisation d'e-mail.
    const isOwner = chatOwnerMatches({
      chatUserId: chat.userId,
      email: user.email,
      userId,
      username: (user as { username?: string | null }).username ?? null,
    });

    if (!isOwner) {
      console.warn(
        `[chat-api] DELETE refusé : l'utilisateur ${userId} (${user.email}) n'est pas propriétaire de la discussion ${id} (propriétaire: ${chat.userId})`
      );
      return new ChatbotError("forbidden:chat").toResponse();
    }

    const deletedChat = await deleteChatById({ id });
    return Response.json(deletedChat ?? { id, success: true }, { status: 200 });
  } catch (error) {
    if (error instanceof ChatbotError) {
      console.error(
        `[chat-api] DELETE error code=${error.type}:${error.surface} message="${error.message}"`
      );
      return error.toResponse();
    }
    console.error("[chat-api] DELETE unexpected error:", error);
    return new ChatbotError("offline:chat").toResponse();
  }
}
