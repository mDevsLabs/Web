// @ts-nocheck
/**
 * Handler HTTP du chat mAI Vibe (conversation, outils, fournisseurs,
 * quota). Extrait de `vibe-mai-chat.ts`.
 */
import {
  isInstaboxFamilyModelId,
  toCanonicalInstaboxModelId,
} from "@/lib/ai/instabox-access";
import {
  getInstaboxApiKey,
  getInstaboxBaseUrl,
  hasInstaboxApiKey,
} from "@/lib/ai/instabox-client";
import { injectMaiIdentityPrompt } from "@/lib/ai/mai-identity";
import {
  extractToken,
  getDb,
  getTierMaiTokenLimit,
  getUserQuotaBoost,
  getWeekData,
  isPaidTier,
  rateLimitShared,
  verifyToken,
} from "./config";
import {
  isFreeModelId,
  ModelAccessError,
  requireChatModel,
} from "./openrouter-models";
import { fetchOpenRouter } from "./openrouter-fetch";
import {
  blocPersonnalisationCompte,
  buildPersonalContextBlock,
} from "./vibe-mai-chat-context";
import { reserveWeeklyTokens, settleWeeklyTokens } from "./vibe-mai-chat-quota";
import {
  buildPostContext,
  detectTool,
  ensureMAIConversations,
  formatToolReply,
  getOpenRouterKey,
  getOrCreateConversation,
  getUserAutoApprove,
  makeToolCallRecord,
  maybeAutoTitleConversation,
  resolveOwnedConversation,
  saveMAIMessage,
  VISION_CAPABLE_MODELS,
} from "./vibe-mai-core";
import { MAIAgentFleet, SENSITIVE_TOOLS } from "./vibe-mai-fleet";
import { extractMaiReasoning } from "./vibe-mai-reasoning";
import { isToolEnabledForUser, TOOL_EXECUTORS } from "./vibe-tools";

export async function handleMAIChat(c: any) {
    // Réservation de quota à restituer si le fournisseur ne répond pas.
    const maiReservation = {
      estimated: 0,
      settled: false,
      userId: 0,
      weekStartStr: "",
    };
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const {
        message,
        execute_tool,
        model,
        context,
        conversation_id,
        reasoning_effort,
      } = await c.req.json();
      if (!message?.trim()) return c.json({ error: "Message requis." }, 400);

      // Modèle demandé par le client (sélecteur mAI), sinon réglage utilisateur
      const effectiveModel =
        model || (await MAIAgentFleet.getUserDefaultModel(userId));

      // Anti-abus partagé entre isolates.
      if (!(await rateLimitShared(`mai-chat:${userId}`, 30, 60_000))) {
        return c.json(
          { error: "Trop de messages mAI. Patientez un instant." },
          429
        );
      }

      const sql = getDb();
      const userRows =
        await sql`SELECT username, tier FROM users WHERE id = ${userId} LIMIT 1`;
      const usernameBrut = String(userRows[0]?.username || "").trim();
      const username = usernameBrut || "Ami";
      const personnalisationPromise = blocPersonnalisationCompte(
        sql,
        userId,
        usernameBrut
      );
      // Le forfait de la BASE est l'autorité (pas le JWT, pas la présence
      // d'une clé OpenRouter côté plateforme).
      const tier = String(userRows[0]?.tier || "Free");
      const paid = isPaidTier(tier);

      const { weekStartStr } = getWeekData();
      maiReservation.userId = userId;
      maiReservation.weekStartStr = weekStartStr;
      const [quotaRow, maiBoost] = await Promise.all([
        sql`SELECT tokens_used FROM weekly_usage WHERE user_id = ${userId}::integer AND week_start = ${weekStartStr}::date LIMIT 1`.catch(
          () => [] as any[]
        ),
        getUserQuotaBoost(sql, userId, "mai"),
      ]);
      const weeklyLimit = getTierMaiTokenLimit(tier) + maiBoost;
      const weeklyUsed = Number(quotaRow[0]?.tokens_used || 0);
      if (weeklyUsed >= weeklyLimit) {
        return c.json(
          {
            code: "mai_quota_exceeded",
            error: "Votre quota mAI hebdomadaire est épuisé.",
            limit: weeklyLimit,
            used: weeklyUsed,
          },
          429
        );
      }

      // ── Conversation persistée: contexte complet pour chaque message ──
      await ensureMAIConversations();
      const requestedConv = await resolveOwnedConversation(
        sql,
        userId,
        conversation_id
      );
      if (requestedConv.invalid) {
        return c.json({ error: "Conversation introuvable." }, 404);
      }
      const conversationId =
        requestedConv.id || (await getOrCreateConversation(sql, userId));
      let savedUser: any = null;
      if (conversationId) {
        savedUser = await saveMAIMessage(
          sql,
          conversationId,
          "user",
          String(message).trim()
        );
        // Titre automatique de la conversation au premier message utilisateur
        try {
          const cnt = await sql`
            SELECT COUNT(*) AS n FROM mai_messages
            WHERE conversation_id = ${conversationId}::uuid AND sender_role = 'user'
          `;
          if (Number(cnt[0]?.n || 0) === 1) {
            await maybeAutoTitleConversation(
              sql,
              conversationId,
              String(message)
            );
          }
        } catch {}
      }
      // Historique récent (20 derniers échanges, sans le message courant)
      let historyMessages: Array<{
        role: "user" | "assistant";
        content: string;
      }> = [];
      if (conversationId) {
        try {
          const historyRows = await sql`
            SELECT sender_role, content FROM mai_messages
            WHERE conversation_id = ${conversationId}::uuid
            ORDER BY created_at DESC
            LIMIT 21
          `;
          historyMessages = historyRows
            .filter((r: any) => r.content && String(r.content).trim())
            .slice(1) // le message courant vient d'être inséré
            .reverse()
            .map((r: any) => ({
              content: String(r.content).slice(0, 4000),
              role: r.sender_role === "assistant" ? "assistant" : "user",
            }));
        } catch (historyErr) {
          console.warn("[vibe-mai] Historique non chargé:", historyErr);
        }
      }

      // Post mentionné: contenu + stats + premiers commentaires + médias (fichiers)
      let postContextBlock = "";
      let postImageParts: any[] = [];
      if (context?.post_id) {
        const postCtx = await buildPostContext(
          sql,
          String(context.post_id),
          userId
        );
        if (postCtx) {
          postContextBlock = `\n\n---\n${postCtx.text}`;
          postImageParts = postCtx.imageParts;
        }
      }

      // Personnalisation du contexte (opt-in granulaire via user_settings)
      const personalContextBlock = await buildPersonalContextBlock(
        sql,
        userId
      );

      let toolToRun: string | null = execute_tool?.name || null;
      let toolArgs: any = execute_tool?.args || {};

      if (!toolToRun) {
        const detected = detectTool(message.trim());
        if (detected) {
          toolToRun = detected.toolToRun;
          toolArgs = detected.toolArgs;
        }
      }

      // ── Filtre des outils activés par l'utilisateur (Paramètres → Outils mAI) ──
      // Un outil désactivé n'est ni détecté ni exécutable pour cet utilisateur.
      if (toolToRun && !(await isToolEnabledForUser(userId, toolToRun))) {
        const reply = ` L'outil « ${toolToRun}» est désactivé dans vos Paramètres → Outils mAI. Activez-le pour l'utiliser.`;
        const record = makeToolCallRecord({
          args: toolArgs,
          model: effectiveModel,
          name: toolToRun,
          status: "disabled",
        });
        let savedAssistant: any = null;
        if (conversationId) {
          savedAssistant = await saveMAIMessage(
            sql,
            conversationId,
            "assistant",
            reply,
            { toolCalls: [record] }
          );
        }
        return c.json({
          assistant_message_id: savedAssistant?.id || null,
          conversation_id: conversationId || null,
          modelUsed: effectiveModel,
          reply,
          toolCalls: [record],
          toolExecuted: null,
          user_message_id: savedUser?.id || null,
        });
      }

      // ── Flux d'approbation utilisateur ──────────────────────────────
      // Un outil sensible n'est exécuté que si l'utilisateur l'approuve,
      // sauf si `mai_auto_approve_tools` est activé dans ses paramètres.
      if (toolToRun && SENSITIVE_TOOLS.includes(toolToRun)) {
        const autoApprove = await getUserAutoApprove(sql, userId);
        if (!autoApprove) {
          const reply = ` **Approbation requise**: mAI souhaite exécuter l'outil « ${toolToRun}» sur votre compte. Confirmez ou refusez dans le panneau ci-dessus.`;
          const record = makeToolCallRecord({
            args: toolArgs,
            model: effectiveModel,
            name: toolToRun,
            status: "pending_approval",
          });
          let savedAssistant: any = null;
          if (conversationId) {
            savedAssistant = await saveMAIMessage(
              sql,
              conversationId,
              "assistant",
              reply,
              { toolCalls: [record] }
            );
          }
          return c.json({
            assistant_message_id: savedAssistant?.id || null,
            conversation_id: conversationId || null,
            modelUsed: effectiveModel,
            pendingTool: { args: toolArgs, name: toolToRun },
            reply,
            requiresApproval: true,
            toolCalls: [record],
            toolExecuted: null,
            user_message_id: savedUser?.id || null,
          });
        }
      }

      let reply = `Bonjour @${username}! Je suis mAI. Comment puis-je vous aider?`;
      let providerResponded = false;
      let modelUsed = effectiveModel;
      // Déclarés à la portée du handler : la branche « outil » (else if) atteint
      // elle aussi le décompte des tokens, et une déclaration locale à la branche
      // fournisseur levait un ReferenceError à l'exécution.
      let capturedUsage: {
        completion_tokens?: number;
        prompt_tokens?: number;
        total_tokens?: number;
      } | null = null;
      let capturedReasoning = "";

      let toolResult: any = null;
      if (toolToRun) {
        // Registre vibe-tools d'abord (couvre les outils sans case dans la flotte,
        // ex. analyze_creator_stats), flotte en repli.
        const executor = TOOL_EXECUTORS[toolToRun];
        toolResult = executor
          ? await executor(userId, toolArgs)
          : await MAIAgentFleet.executeTool(toolToRun, toolArgs, userId);
      }

      if (!toolToRun) {
        const openRouterApiKey = await getOpenRouterKey(sql, userId);

        // Alias historiques → identifiants du catalogue. Tout autre identifiant
        // est validé par le catalogue ET le forfait : un modèle inconnu ou
        // hors forfait est refusé AVANT l'appel fournisseur.
        const MIA_MODEL_ALIASES: Record<string, string> = {
          default: "poolside/laguna-xs-2.1:free",
          "mai-1.5-apex": "openai/gpt-4o",
          "mai-1.5-light": "poolside/laguna-xs-2.1:free",
          "openrouter/free": "poolside/laguna-xs-2.1:free",
        };
        const requestedModel =
          MIA_MODEL_ALIASES[String(effectiveModel)] ||
          String(effectiveModel || "");

        let primaryStored: Awaited<ReturnType<typeof requireChatModel>>;
        try {
          primaryStored = await requireChatModel(sql, requestedModel, paid);
        } catch (modelError) {
          if (modelError instanceof ModelAccessError) {
            return c.json(
              {
                error: {
                  code: modelError.code,
                  message: modelError.message,
                },
              },
              modelError.status
            );
          }
          throw modelError;
        }

        const hasImages = postImageParts.length > 0;
        const requestedPrimaryModel = primaryStored.id;
        let primaryModel = primaryStored.id;
        let respondingModel: string | null = null;
        // Images jointes → modèle vision autorisé pour le forfait. Un compte
        // Free ne reçoit PAS un modèle payant par la seule présence de la clé
        // OPENROUTER_API_KEY de la plateforme.
        if (
          hasImages &&
          !VISION_CAPABLE_MODELS.has(primaryModel) &&
          !VISION_CAPABLE_MODELS.has(primaryModel.toLowerCase())
        ) {
          const visionModelId = paid
            ? "openai/gpt-4o"
            : "google/gemini-2.5-flash:free";
          try {
            const visionStored = await requireChatModel(
              sql,
              visionModelId,
              paid
            );
            primaryModel = visionStored.id;
          } catch {
            return c.json(
              {
                error: {
                  code: "vision_requires_paid",
                  message:
                    "L'analyse d'images jointes nécessite un modèle vision autorisé par votre forfait.",
                },
              },
              403
            );
          }
        }
        const modelsToTry = [primaryModel];
        const fallbackModels = hasImages
          ? ["google/gemini-2.5-flash:free", "google/gemini-2.5-flash"]
          : [
              "poolside/laguna-xs-2.1:free",
              "nvidia/nemotron-3.5-lightning:free",
            ];
        for (const fallback of fallbackModels) {
          if (!paid && !isFreeModelId(fallback)) continue;
          if (!modelsToTry.includes(fallback)) modelsToTry.push(fallback);
        }

        // Réserve AVANT l'appel fournisseur (concurrence comprise), puis
        // ajustement sur l'usage réel. Un échec fournisseur rend la place.
        const estimated = Math.max(
          64,
          Math.ceil((String(message).length + postContextBlock.length) / 4) +
            256
        );
        const estimatedReservation = Math.min(estimated, weeklyLimit);
        const reservation = await reserveWeeklyTokens(
          sql,
          userId,
          weekStartStr,
          estimatedReservation,
          weeklyLimit
        );
        if (!reservation.ok) {
          return c.json(
            {
              code: "mai_quota_exceeded",
              error: "Votre quota mAI hebdomadaire est épuisé.",
              limit: weeklyLimit,
              used: reservation.used,
            },
            429
          );
        }
        maiReservation.estimated = estimatedReservation;

        const personnalisation = await personnalisationPromise;
        const userText = `${message.trim()}${postContextBlock}${personalContextBlock}`;
        const userContent: any = hasImages
          ? [{ text: userText, type: "text" }, ...postImageParts]
          : userText;
        const systemContent =
          "Tu es mAI, l'intelligence artificielle intégrée au réseau social Vibe. Tu es concis, créatif, pertinent et tu réponds en français avec des émojis." +
          " Tu connais l'historique de la conversation en cours: apporte ta réponse en continuité naturelle avec les échanges précédents, sans redemander des informations déjà données." +
          (hasImages
            ? " Des images sont jointes à la publication mentionnée: analyse-les directement."
            : "") +
          (postContextBlock
            ? " Une publication Vibe est jointe à la fin du message: base ta réponse sur son contenu, ses statistiques et ses commentaires."
            : "") +
          personnalisation;

        if (openRouterApiKey || (isInstaboxFamilyModelId(primaryModel) && hasInstaboxApiKey())) {
          for (const candidate of modelsToTry) {
            try {
              const isInstaboxCandidate = isInstaboxFamilyModelId(candidate);
              if (isInstaboxCandidate && hasInstaboxApiKey()) {
                const instaboxModel = toCanonicalInstaboxModelId(candidate);
                const instaboxPayload = injectMaiIdentityPrompt(
                  {
                    messages: [
                      { content: systemContent, role: "system" },
                      ...historyMessages,
                      { content: userContent, role: "user" },
                    ],
                    model: instaboxModel,
                  },
                  candidate,
                  "openai"
                );
                const instaboxRes = await fetch(
                  `${getInstaboxBaseUrl()}/chat/completions`,
                  {
                    body: JSON.stringify(instaboxPayload),
                    headers: {
                      Authorization: `Bearer ${getInstaboxApiKey()}`,
                      "Content-Type": "application/json",
                    },
                    method: "POST",
                    signal: AbortSignal.timeout(30_000),
                  }
                );
                if (instaboxRes.ok) {
                  const aiData = await instaboxRes.json();
                  const aiMsg = aiData.choices?.[0]?.message;
                  const textOutput = aiMsg?.content;
                  if (textOutput?.trim()) {
                    reply = textOutput.trim();
                    providerResponded = true;
                    respondingModel = candidate;
                    capturedUsage = aiData.usage || null;
                    capturedReasoning = extractMaiReasoning(aiMsg);
                    break;
                  }
                }
                continue;
              }
              if (!openRouterApiKey) continue;
              const aiRes = await fetchOpenRouter(
                "https://openrouter.ai/api/v1/chat/completions",
                {
                  body: JSON.stringify({
                    messages: [
                      {
                        content: systemContent,
                        role: "system",
                      },
                      ...historyMessages,
                      { content: userContent, role: "user" },
                    ],
                    model: candidate,
                    ...(reasoning_effort
                      ? { reasoning: { effort: reasoning_effort } }
                      : {}),
                  }),
                  headers: {
                    Authorization: `Bearer ${openRouterApiKey}`,
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://mai-officiel.vercel.app",
                    "X-Title": "mAI Social Assistant",
                  },
                  method: "POST",
                }
              );

              if (aiRes.ok) {
                const aiData = await aiRes.json();
                const message = aiData.choices?.[0]?.message;
                const textOutput = message?.content;
                if (textOutput?.trim()) {
                  reply = textOutput.trim();
                  providerResponded = true;
                  respondingModel = candidate;
                  capturedUsage = aiData.usage || null;
                  capturedReasoning = extractMaiReasoning(message);
                  break;
                }
              }
            } catch (e) {
              console.warn(
                `[mAI Chat] Erreur sur ${candidate}, essai du suivant...`,
                e
              );
            }
          }
        }

        if (!providerResponded) {
          if (maiReservation.estimated > 0 && !maiReservation.settled) {
            let refunded = false;
            for (let attempt = 1; attempt <= 2 && !refunded; attempt++) {
              try {
                await settleWeeklyTokens(
                  sql,
                  userId,
                  weekStartStr,
                  -maiReservation.estimated
                );
                refunded = true;
                maiReservation.settled = true;
              } catch (refundError) {
                console.error(
                  `[mAI Chat] Échec restitution quota (tentative ${attempt}/2):`,
                  refundError
                );
              }
            }
          }
          return c.json(
            {
              code: "upstream_error",
              error: "Le service rencontre momentanément des difficultés",
              message: "Le service rencontre momentanément des difficultés",
            },
            502
          );
        }

        // Le modèle principal garde l'identifiant demandé (un alias n'expose
        // jamais son modèle sous-jacent) ; un secours ou un modèle vision
        // substitué est annoncé tel quel.
        modelUsed =
          respondingModel === requestedPrimaryModel
            ? effectiveModel
            : (respondingModel ?? effectiveModel);
      } else if (toolResult?.success) {
        reply = formatToolReply(toolToRun, toolResult.result, username);
      } else if (toolResult && !toolResult.success) {
        reply = ` L'action n'a pas pu être exécutée: ${toolResult.error}`;
      }

      // Persistance de la réponse mAI (avec les outils utilisés — chips du chat)
      const toolCallRecords = toolToRun
        ? [
            makeToolCallRecord({
              args: toolArgs,
              error:
                toolResult && !toolResult.success
                  ? toolResult.error || "Erreur d'exécution"
                  : null,
              model: effectiveModel,
              name: toolToRun,
              result: toolResult,
              status: toolResult?.success ? "executed" : "error",
            }),
          ]
        : [];
      let savedAssistant: any = null;
      if (conversationId) {
        savedAssistant = await saveMAIMessage(
          sql,
          conversationId,
          "assistant",
          reply,
          { reasoning: capturedReasoning, toolCalls: toolCallRecords }
        );
      }

      // Décompte précis des tokens
      const inputTokens = Number(
        capturedUsage?.prompt_tokens || Math.ceil((message || "").length / 4)
      );
      const outputTokens = Number(
        capturedUsage?.completion_tokens || Math.ceil((reply || "").length / 4)
      );
      const totalTokens = Number(
        capturedUsage?.total_tokens || inputTokens + outputTokens
      );
      // Aucun appel fournisseur réussi → aucune consommation facturable : la
      // réservation est intégralement rendue.
      const billedTokens = providerResponded ? totalTokens : 0;

      if (maiReservation.estimated > 0 && !maiReservation.settled) {
        const delta = billedTokens - maiReservation.estimated;
        let settledOk = false;
        for (let attempt = 1; attempt <= 2 && !settledOk; attempt++) {
          try {
            await settleWeeklyTokens(sql, userId, weekStartStr, delta);
            settledOk = true;
            maiReservation.settled = true;
          } catch (settleError) {
            console.error(
              `[mAI Chat] Règlement du quota impossible (tentative ${attempt}/2):`,
              settleError
            );
          }
        }
      }

      return c.json({
        assistant_message_id: savedAssistant?.id || null,
        conversation_id: conversationId || null,
        inputTokens: providerResponded ? inputTokens : 0,
        modelUsed,
        outputTokens: providerResponded ? outputTokens : 0,
        reasoning: capturedReasoning,
        reply,
        tokensUsed: billedTokens,
        toolCalls: toolCallRecords,
        toolExecuted: toolToRun
          ? { name: toolToRun, result: toolResult }
          : null,
        usage: {
          completion_tokens: providerResponded ? outputTokens : 0,
          prompt_tokens: providerResponded ? inputTokens : 0,
          total_tokens: billedTokens,
        },
        user_message_id: savedUser?.id || null,
      });
    } catch (err: any) {
      // Une erreur après réservation (persistance, réseau) ne doit pas laisser
      // une place débitée : restitution idempotente avec retry et journalisation.
      if (maiReservation.estimated > 0 && !maiReservation.settled) {
        let refunded = false;
        for (let attempt = 1; attempt <= 2 && !refunded; attempt++) {
          try {
            await settleWeeklyTokens(
              getDb(),
              maiReservation.userId,
              maiReservation.weekStartStr,
              -maiReservation.estimated
            );
            refunded = true;
            maiReservation.settled = true;
          } catch (refundError) {
            console.error(
              `[mAI Chat] Restitution quota impossible en erreur (tentative ${attempt}/2):`,
              refundError
            );
          }
        }
      }
      console.error("[Vibe API] mAI Chat Error:", err);
      return c.json(
        {
          code: "internal_error",
          error: "Le service rencontre momentanément des difficultés",
          message: "Le service rencontre momentanément des difficultés",
        },
        500
      );
    }
}
