import { after } from "next/server";
import { chatOwnerMatches } from "@/lib/agent/channel";
import { resolveModelMaxOutput } from "@/lib/ai/models";
import { fetchUserModels } from "@/lib/ai/models.server";
import {
  getPromoAccessErrorMessage,
  resolvePromoModelRuntime,
} from "@/lib/ai/promo-models.server";
import { getLanguageModel } from "@/lib/ai/providers";
import { createReasoningDetailsSink } from "@/lib/ai/reasoning-details";
import {
  getModelCapabilitiesFor,
  isModelAllowedForTier,
  resolveReasoningEffort,
} from "@/lib/ai/registry";
import { MAI_SERVER_DIFFICULTIES_MESSAGE } from "@/lib/ai/server-error-message";
import { resolveReliableTimezone } from "@/lib/ai/tools/calendar-reminder";
import { mergeToolHints } from "@/lib/ai/tools/hints";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  authenticateChatRequest,
  enforceChatRateLimit,
  reserveWeeklyTokenQuota,
} from "@/lib/chat/auth";
import { buildChatContext } from "@/lib/chat/context";
import { loadMcpContext } from "@/lib/chat/mcp";
import { buildMemoryContext } from "@/lib/chat/memory";
import { buildPromptAddendum } from "@/lib/chat/prompt";
import { estimateQuotaReservationTokens } from "@/lib/chat/quota-estimate";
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
import { getMaySettings } from "@/lib/may/settings";
import {
  getPluginManifest,
  getReadToolIdsForPluginIds,
} from "@/lib/plugins/core/catalog";
import {
  createPluginTools,
  getPluginSystemHints,
} from "@/lib/plugins/core/server";
import { customPluginChatTools } from "@/lib/plugins/core/user-plugin-tools";
import { buildDeclarativeAppAiTools } from "@/lib/tools-platform/runtime-bridge";
import { buildPostRequestBodySchema, type PostRequestBody } from "./schema";

export async function POST(request: Request) {
  let requestBody: PostRequestBody | undefined;
  let quotaReservation: Awaited<
    ReturnType<typeof reserveWeeklyTokenQuota>
  > | null = null;
  let quotaHandedOffToStream = false;
  try {
    // Authentification autoritative AVANT toute lecture du corps : un appelant
    // non authentifié ne fait pas allouer de mémoire, et le schéma Zod utilise
    // le forfait autoritatif résolu (`auth.maiUser.tier`) et jamais le JWT.
    const { auth, error } = await authenticateChatRequest();

    if (error === "forbidden") {
      return new ChatbotError("forbidden:api").toResponse();
    }

    if (error === "unauthorized" || !auth) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT,
      {
        invalidJsonResponse: () => {
          console.error(
            "[chat-api] rejected guard=json_parse message=corps JSON illisible"
          );
          return new ChatbotError("bad_request:api").toResponse();
        },
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }

    const parsed = buildPostRequestBodySchema(auth.maiUser.tier).safeParse(
      bodyResult.data
    );
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
        .join("; ");
      console.error(`[chat-api] rejected guard=schema issues="${issues}"`);
      return new ChatbotError("bad_request:api").toResponse();
    }
    requestBody = parsed.data;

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
    };

    // 1. Réservation atomique du quota et contrôle anti-rafale en parallèle :
    // économise un aller-retour réseau complet sur le chemin critique de chaque
    // envoi. `Promise.allSettled` garantit la libération de la réservation si
    // le rate-limit rejette.
    const requestedModelId = String((body as any).selectedChatModel ?? "");
    const estimatedReserveTokens = estimateQuotaReservationTokens({
      message: body.message,
      messages: body.messages,
      modelMaxOutput: resolveModelMaxOutput(requestedModelId),
      prompt: body.pendingPrompt?.text ?? null,
      systemPrompt: body.customInstructions ?? null,
    });
    const [quotaOutcome, rateLimitOutcome] = await Promise.allSettled([
      reserveWeeklyTokenQuota({
        reserveTokens: estimatedReserveTokens,
        resetAt: auth.maiUser.resetAt,
        tier: auth.maiUser.tier,
        tokensUsedHint: auth.maiUser.tokensUsed,
        userId: auth.userId,
      }),
      enforceChatRateLimit(request, auth.userId),
    ]);
    if (quotaOutcome.status === "fulfilled") {
      quotaReservation = quotaOutcome.value;
    }
    if (rateLimitOutcome.status === "rejected") {
      throw rateLimitOutcome.reason;
    }
    if (quotaOutcome.status === "rejected") {
      throw quotaOutcome.reason;
    }
    if (quotaReservation?.response) {
      return quotaReservation.response;
    }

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

    const effectiveGhostMode = body.isGhostMode ?? false;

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
      regenerateVariant: body.regenerateVariant ?? null,
      voiceMode: body.voiceMode === true,
      voiceLabel: body.voiceLabel ?? null,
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
      const commandId = body.pendingPrompt.commandId;
      const runIncrement = () =>
        incrementCustomCommandUsage({
          id: commandId,
          userId: auth.userId,
        });
      try {
        after(runIncrement);
      } catch {
        void runIncrement();
      }
    }

    // 3. Mémoire, plugins et catalogue de modèles. Le catalogue est celui du
    // compte (fetchUserModels), le même que l'Agent : une heuristique sur le
    // nom classerait Flint « sans outils » alors que supported_parameters
    // contient `tools`. Un modèle absent du catalogue n'en reçoit pas.
    const [memoryCtx, pluginInstallations, models, maySettingsRow] =
      await Promise.all([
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
        ctx.isGhostMode
          ? Promise.resolve(null)
          : getMaySettings(ctx.userId).catch(() => null),
      ]);
    const userTimezone = resolveReliableTimezone([
      body.clientTimezone,
      maySettingsRow?.timezone,
    ]);
    const requestedCatalogModel = models.find(
      (candidate) =>
        candidate.id === ctx.chatModel ||
        candidate.id.toLowerCase() === ctx.chatModel.toLowerCase()
    );
    if (!requestedCatalogModel) {
      const promoResolution = await resolvePromoModelRuntime(
        ctx.chatModel
      ).catch(() => ({ status: "not_found" as const }));
      const promoError = getPromoAccessErrorMessage(
        promoResolution,
        ctx.maiUser.tier
      );
      if (promoError) {
        return errorResponse("model_access_denied", {
          message: promoError,
        });
      }
    }
    if (
      !isModelAllowedForTier(ctx.chatModel, ctx.maiUser.tier, {
        fournisseur: requestedCatalogModel?.fournisseur,
        isFree: requestedCatalogModel?.isFree,
        minTier: requestedCatalogModel?.promo?.minTier ?? null,
        promo: requestedCatalogModel?.promo ?? null,
      })
    ) {
      return errorResponse("model_access_denied", {
        message:
          "Ce modèle est réservé aux forfaits mAI Plus, Pro et Max. Passez à un forfait supérieur ou choisissez un modèle gratuit.",
      });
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
    const enabledPluginIds = [
      ...new Set(
        pluginInstallations.flatMap((installation) => {
          if (!installation.isEnabled) return [];
          const plugin = getPluginManifest(installation.pluginId);
          return plugin ? [plugin.id] : [];
        })
      ),
    ];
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
      requestSignal: request.signal,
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

        const declarativeApps = ctx.isGhostMode
          ? { toolIds: [] as string[], tools: {} }
          : await buildDeclarativeAppAiTools({
              chatId: ctx.chat?.id ?? null,
              mode: "chat",
              userId: ctx.userId,
            }).catch(() => ({ toolIds: [] as string[], tools: {} }));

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
            userTimezone,
          },
          mcpCtx.mcpTools,
          { ...pluginTools, ...customPlugins.tools, ...declarativeApps.tools }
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
      quotaReservation: quotaReservation ?? undefined,
      reasoningEffort: resolvedReasoning.effort,
      reasoningSink,
      reasoningSupported,
      voiceMode: body.voiceMode === true,
    });
    quotaHandedOffToStream = true;

    return createChatStreamResponse({
      chatId: ctx.id,
      isGhostMode: ctx.isGhostMode,
      stream,
    });
  } catch (error) {
    if (!quotaHandedOffToStream) {
      await quotaReservation?.release();
    }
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
  } finally {
    if (!quotaHandedOffToStream) {
      await quotaReservation?.release();
    }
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
