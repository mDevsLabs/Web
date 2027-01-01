// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
import { fetchOpenRouter } from "./openrouter-fetch";
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI: RÉGÉNÉRATION & EXÉCUTION D'OUTILS
 * (vibe-mai-execute.ts)
 * Régénération de la dernière réponse, exécution d'un outil approuvé et refus
 * d'un outil sensible. Mêmes contrôles que le chat: catalogue, outils
 * activés, approbation, débit et quotas. Scindé de vibe-mai.ts (limite de
 * découpage modulaire historique).
 * ============================================================================
 */

import type { Hono } from "hono";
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
  withTransaction,
} from "./config";
import {
  isFreeModelId,
  ModelAccessError,
  requireChatModel,
} from "./openrouter-models";
import type { RegisterMultiFn } from "./vibe-common";
import { reserveWeeklyTokens, settleWeeklyTokens } from "./vibe-mai-chat-quota";
import {
  buildPostContext,
  ensureMAIConversations,
  finalizePendingToolMessage,
  formatToolReply,
  getOpenRouterKey,
  getOrCreateConversation,
  getUserAutoApprove,
  makeToolCallRecord,
  resolveOwnedConversation,
  saveMAIMessage,
} from "./vibe-mai-core";
import { MAIAgentFleet, SENSITIVE_TOOLS } from "./vibe-mai-fleet";
import { extractMaiReasoning } from "./vibe-mai-reasoning";
import {
  isToolEnabledForUser,
  MAI_TOOLS_CATALOG,
  TOOL_EXECUTORS,
} from "./vibe-tools";

const TOOL_EXECUTION_TOKEN_COST = 250;

const MIA_MODEL_ALIASES: Record<string, string> = {
  default: "poolside/laguna-xs-2.1:free",
  "mai-1.5-apex": "openai/gpt-4o",
  "mai-1.5-light": "poolside/laguna-xs-2.1:free",
  "openrouter/free": "poolside/laguna-xs-2.1:free",
};

async function settleWithRetry(
  sql: any,
  userId: number,
  weekStartStr: string,
  delta: number,
  label: string
): Promise<boolean> {
  if (!Number.isFinite(delta) || delta === 0) return true;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await settleWeeklyTokens(sql, userId, weekStartStr, delta);
      return true;
    } catch (err) {
      console.error(
        `[${label}] Règlement du quota impossible (tentative ${attempt}/2):`,
        err
      );
    }
  }
  return false;
}

export function registerVibeMAIExecuteRoutes(
  _app: Hono,
  registerMulti: RegisterMultiFn
) {
  // 1bis-bis. RÉGÉNÉRATION DE LA DERNIÈRE RÉPONSE mAI
  // Rejoue le dernier message utilisateur (éventuellement avec le post joint),
  // génère une nouvelle réponse puis remplace atomiquement les anciennes
  // réponses assistant uniquement après succès fournisseur.
  const handleMAIRegenerate = async (c: any) => {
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

      // Anti-abus partagé entre isolates (parité avec le chat mAI).
      if (!(await rateLimitShared(`mai-regenerate:${userId}`, 30, 60_000))) {
        return c.json(
          { error: "Trop de requêtes de régénération. Patientez un instant." },
          429
        );
      }

      const body = await c.req.json().catch(() => ({}) as any);
      const reasoningEffort =
        typeof body?.reasoning_effort === "string"
          ? body.reasoning_effort
          : null;
      const sql = getDb();

      // Le forfait de la BASE est l'autorité (jamais le JWT ni la clé plateforme).
      const userRows =
        await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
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

      await ensureMAIConversations();
      const conv = await resolveOwnedConversation(
        sql,
        userId,
        body?.conversation_id
      );
      if (conv.invalid) {
        return c.json({ error: "Conversation introuvable." }, 404);
      }
      const conversationId =
        conv.id || (await getOrCreateConversation(sql, userId));

      if (!conversationId)
        return c.json({ error: "Conversation indisponible." }, 503);
      const lastUserRows = conversationId
        ? await sql`
            SELECT id, content, created_at FROM mai_messages
            WHERE conversation_id = ${conversationId}::uuid AND sender_role = 'user' AND content IS NOT NULL
            ORDER BY created_at DESC LIMIT 1
          `
        : [];
      if (lastUserRows.length === 0) {
        return c.json({ error: "Aucun message à régénérer." }, 400);
      }
      const lastUser: any = lastUserRows[0];

      // Validation stricte du modèle contre le catalogue et le forfait avant
      // tout appel fournisseur ou mutation.
      const effectiveModel =
        body?.model || (await MAIAgentFleet.getUserDefaultModel(userId));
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

      const primaryModel = primaryStored.id;

      // Historique antérieur (hors message courant), même filtre que le chat
      let historyMessages: any[] = [];
      try {
        const historyRows = await sql`
          SELECT sender_role, content FROM mai_messages
          WHERE conversation_id = ${conversationId}::uuid AND content IS NOT NULL
            AND created_at < ${lastUser.created_at}
          ORDER BY created_at DESC LIMIT 20
        `;
        historyMessages = historyRows
          .slice()
          .reverse()
          .map((m: any) => ({
            content: String(m.content).slice(0, 4000),
            role: m.sender_role === "assistant" ? "assistant" : "user",
          }));
      } catch {}

      // Contexte de post optionnel (même comportement que le chat mAI)
      let postContextBlock = "";
      const contextPostId = body?.context?.post_id;
      if (contextPostId) {
        const postCtx = await buildPostContext(
          sql,
          String(contextPostId),
          userId
        );
        if (postCtx) postContextBlock = `\n\n${postCtx.text}`;
      }

      // Réservation atomique AVANT l'appel fournisseur : empêche tout
      // contournement concurrent du quota hebdomadaire.
      const estimated = Math.max(
        64,
        Math.ceil(
          (String(lastUser.content || "").length + postContextBlock.length) / 4
        ) + 256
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

      const openRouterApiKey = await getOpenRouterKey(sql, userId);

      const rawVariant = body?.regenerate_variant;
      const variantInstruction =
        rawVariant === "shorter"
          ? " CONSIGNE : reformule ta réponse de façon nettement plus courte, concise et directe."
          : rawVariant === "longer"
            ? " CONSIGNE : développe davantage ta réponse avec plus de détails et d'exemples."
            : "";

      const systemContent =
        "Tu es mAI, l'intelligence artificielle intégrée au réseau social Vibe. Tu es concis, créatif, pertinent et tu réponds en français avec des émojis." +
        " Tu connais l'historique de la conversation en cours: apporte ta réponse en continuité naturelle avec les échanges précédents, sans redemander des informations déjà données." +
        (postContextBlock
          ? " Une publication Vibe est jointe à la fin du message: base ta réponse sur son contenu, ses statistiques et ses commentaires."
          : "") +
        variantInstruction;

      const modelsToTry = [primaryModel];
      for (const fallback of [
        "poolside/laguna-xs-2.1:free",
        "nvidia/nemotron-3.5-lightning:free",
      ]) {
        if (!paid && !isFreeModelId(fallback)) continue;
        if (!modelsToTry.includes(fallback)) modelsToTry.push(fallback);
      }

      const userPrompt = `${String(lastUser.content).trim()}${postContextBlock}`;
      let reply = "";
      let respondingModel = primaryModel;
      let capturedReasoning = "";
      let capturedUsage: any = null;
      if (
        openRouterApiKey ||
        (isInstaboxFamilyModelId(primaryModel) && hasInstaboxApiKey())
      ) {
        for (const candidate of modelsToTry) {
          try {
            if (isInstaboxFamilyModelId(candidate) && hasInstaboxApiKey()) {
              const instaboxModel = toCanonicalInstaboxModelId(candidate);
              const instaboxPayload = injectMaiIdentityPrompt(
                {
                  messages: [
                    { content: systemContent, role: "system" },
                    ...historyMessages,
                    { content: userPrompt, role: "user" },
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
                  capturedUsage = aiData.usage || null;
                  capturedReasoning = extractMaiReasoning(aiMsg);
                  respondingModel = candidate;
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
                    { content: systemContent, role: "system" },
                    ...historyMessages,
                    {
                      content: userPrompt,
                      role: "user",
                    },
                  ],
                  model: candidate,
                  ...(reasoningEffort
                    ? { reasoning: { effort: reasoningEffort } }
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
                capturedUsage = aiData.usage || null;
                capturedReasoning = extractMaiReasoning(message);
                respondingModel = candidate;
                break;
              }
            }
          } catch (e) {
            console.warn(
              `[mAI Regenerate] Erreur sur ${candidate}, essai du suivant...`,
              e
            );
          }
        }
      }
      if (!reply) {
        if (maiReservation.estimated > 0 && !maiReservation.settled) {
          maiReservation.settled = await settleWithRetry(
            sql,
            userId,
            weekStartStr,
            -maiReservation.estimated,
            "mAI Regenerate"
          );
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

      // Remplacement atomique : les anciennes réponses assistant ne sont
      // supprimées qu'après succès de la génération, dans la même transaction
      // que l'insertion de la nouvelle réponse (zéro perte en cas de panne).
      const trimmedReasoning = capturedReasoning.trim() || null;
      const saved = await withTransaction(async (tx: any) => {
        await tx`
          DELETE FROM mai_messages
          WHERE conversation_id = ${conversationId}::uuid
            AND sender_role = 'assistant'
            AND created_at > ${lastUser.created_at}
        `;
        const inserted = await tx`
          INSERT INTO mai_messages (conversation_id, sender_role, content, tool_calls, tool_call_id, reasoning)
          VALUES (${conversationId}::uuid, 'assistant', ${reply}, NULL, NULL, ${trimmedReasoning})
          RETURNING id, created_at
        `;
        await tx`UPDATE mai_conversations SET updated_at = NOW() WHERE id = ${conversationId}::uuid`;
        return inserted[0] || null;
      });

      // Décompte précis des tokens et règlement du delta sur la réservation.
      const inputTokens = Number(
        capturedUsage?.prompt_tokens ||
          Math.ceil(String(lastUser?.content || "").length / 4)
      );
      const outputTokens = Number(
        capturedUsage?.completion_tokens || Math.ceil((reply || "").length / 4)
      );
      const totalTokens = Number(
        capturedUsage?.total_tokens || inputTokens + outputTokens
      );

      if (maiReservation.estimated > 0 && !maiReservation.settled) {
        const delta = totalTokens - maiReservation.estimated;
        maiReservation.settled = await settleWithRetry(
          sql,
          userId,
          weekStartStr,
          delta,
          "mAI Regenerate"
        );
      }

      return c.json({
        conversation_id: conversationId || null,
        inputTokens,
        message_id: saved?.id || null,
        // Le modèle principal garde l'identifiant demandé (un alias n'expose
        // jamais son modèle sous-jacent) ; un secours est annoncé tel quel.
        modelUsed:
          respondingModel === primaryModel ? effectiveModel : respondingModel,
        outputTokens,
        reasoning: capturedReasoning,
        reply,
        success: true,
        tokensUsed: totalTokens,
        usage: {
          completion_tokens: outputTokens,
          prompt_tokens: inputTokens,
          total_tokens: totalTokens,
        },
        user_message_id: lastUser?.id || null,
      });
    } catch (err: any) {
      if (maiReservation.estimated > 0 && !maiReservation.settled) {
        maiReservation.settled = await settleWithRetry(
          getDb(),
          maiReservation.userId,
          maiReservation.weekStartStr,
          -maiReservation.estimated,
          "mAI Regenerate"
        );
      }
      console.error("[Vibe API] mAI Regenerate Error:", err);
      return c.json(
        {
          code: "internal_error",
          error: "Le service rencontre momentanément des difficultés",
          message: "Le service rencontre momentanément des difficultés",
        },
        500
      );
    }
  };
  registerMulti(
    "post",
    ["/api/vibe/mai/regenerate", "/vibe/mai/regenerate", "/v1/mai/regenerate"],
    handleMAIRegenerate
  );

  // 1bis. EXÉCUTION D'OUTIL APPROUVÉ PAR L'UTILISATEUR
  // Appelé par le front uniquement après confirmation explicite (bouton
  // "Approuver") — ou pour un outil non sensible (lecture seule).
  // Mêmes contrôles que le chat: catalogue, outils activés, approbation
  // des outils sensibles, limite de débit partagée et réservation de quota.
  const handleExecuteTool = async (c: any) => {
    const toolReservation = {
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
        name,
        args = {},
        model,
        approve = false,
        conversation_id,
      } = await c.req.json();
      if (!name) return c.json({ error: "Nom d'outil requis." }, 400);
      const toolName = String(name);

      const catalogTool = MAI_TOOLS_CATALOG.find((t) => t.id === toolName);
      if (!catalogTool?.enabled) {
        return c.json(
          { error: `Outil inconnu ou désactivé: ${toolName}` },
          404
        );
      }

      if (!(await rateLimitShared(`mai-execute:${userId}`, 30, 60_000))) {
        return c.json(
          { error: "Trop de requêtes d'exécution. Réessayez dans une minute." },
          429
        );
      }

      const effectiveModel =
        model || (await MAIAgentFleet.getUserDefaultModel(userId));

      // Conversation ciblée (multi-conversations) — plus récente par défaut
      const sql = getDb();
      const userRows =
        await sql`SELECT tier FROM users WHERE id = ${userId} LIMIT 1`;
      const tier = String(userRows[0]?.tier || "Free");
      const { weekStartStr } = getWeekData();
      toolReservation.userId = userId;
      toolReservation.weekStartStr = weekStartStr;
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

      await ensureMAIConversations();
      const conv = await resolveOwnedConversation(sql, userId, conversation_id);
      if (conv.invalid) {
        return c.json({ error: "Conversation introuvable." }, 404);
      }
      const conversationId =
        conv.id || (await getOrCreateConversation(sql, userId));

      if (!(await isToolEnabledForUser(userId, toolName))) {
        const reply = ` L'outil « ${toolName}» est désactivé dans vos Paramètres → Outils mAI. Activez-le pour l'utiliser.`;
        const record = makeToolCallRecord({
          args,
          model: effectiveModel,
          name: toolName,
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
        });
      }

      if (SENSITIVE_TOOLS.includes(toolName) && approve !== true) {
        const autoApprove = await getUserAutoApprove(sql, userId);
        if (!autoApprove) {
          // Le record « pending_approval» a déjà été persisté par le chat mAI:
          // aucune écriture supplémentaire ici (pas de doublon).
          return c.json({
            conversation_id: conversationId || null,
            modelUsed: effectiveModel,
            pendingTool: { args, name: toolName },
            reply: ` **Approbation requise**: mAI souhaite exécuter l'outil « ${toolName}» sur votre compte. Confirmez ou refusez dans le panneau ci-dessus.`,
            requiresApproval: true,
            toolExecuted: null,
          });
        }
      }

      // Réservation atomique AVANT exécution de l'outil.
      const reservation = await reserveWeeklyTokens(
        sql,
        userId,
        weekStartStr,
        TOOL_EXECUTION_TOKEN_COST,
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
      toolReservation.estimated = TOOL_EXECUTION_TOKEN_COST;

      const executor = TOOL_EXECUTORS[toolName];
      const result = executor
        ? await executor(userId, args)
        : await MAIAgentFleet.executeTool(toolName, args, userId);
      const reply = result.success
        ? formatToolReply(toolName, result.result, "")
        : ` L'action n'a pas pu être exécutée: ${result.error}`;

      if (result.success) {
        // La réservation de 250 jetons correspond déjà au coût forfaitaire.
        toolReservation.settled = true;
      } else if (toolReservation.estimated > 0 && !toolReservation.settled) {
        toolReservation.settled = await settleWithRetry(
          sql,
          userId,
          weekStartStr,
          -toolReservation.estimated,
          "mAI Execute Tool"
        );
      }

      // Persistance: finalise le message « approbation en attente» existant,
      // sinon insère un nouveau message assistant (jamais de doublon).
      const record = makeToolCallRecord({
        args,
        error: result.success ? null : result.error || "Erreur d'exécution",
        model: effectiveModel,
        name: toolName,
        result,
        status: result.success ? "executed" : "error",
      });
      let savedAssistantId: string | null = null;
      if (conversationId) {
        const finalized = await finalizePendingToolMessage(
          sql,
          conversationId,
          toolName,
          {
            error: result.success ? null : result.error || "Erreur d'exécution",
            model: effectiveModel,
            reply,
            result,
            status: result.success ? "executed" : "error",
          }
        );
        if (finalized.id) {
          savedAssistantId = finalized.id;
        } else {
          const saved = await saveMAIMessage(
            sql,
            conversationId,
            "assistant",
            reply,
            { toolCalls: [record] }
          );
          savedAssistantId = saved?.id ? String(saved.id) : null;
        }
      }

      return c.json({
        assistant_message_id: savedAssistantId,
        conversation_id: conversationId || null,
        modelUsed: effectiveModel,
        reply,
        toolCalls: [record],
        toolExecuted: { name: toolName, result },
      });
    } catch (err: any) {
      if (toolReservation.estimated > 0 && !toolReservation.settled) {
        toolReservation.settled = await settleWithRetry(
          getDb(),
          toolReservation.userId,
          toolReservation.weekStartStr,
          -toolReservation.estimated,
          "mAI Execute Tool"
        );
      }
      console.error("[Vibe API] mAI Execute Tool Error:", err);
      return c.json({ error: "Erreur lors de l'exécution de l'outil." }, 500);
    }
  };

  registerMulti(
    "post",
    [
      "/api/vibe/mai/execute-tool",
      "/vibe/mai/execute-tool",
      "/v1/mai/execute-tool",
    ],
    handleExecuteTool
  );

  // 1ter. REFUS D'UN OUTIL SENSIBLE (persistance du flux d'approbation)
  // Appelé par le front quand l'utilisateur refuse: le message assistant
  // « approbation en attente» est finalisé avec le statut « rejected».
  const handleMAIToolRefused = async (c: any) => {
    try {
      const token = extractToken(c.req.raw);
      if (!token) return c.json({ error: "Non authentifié." }, 401);
      const payload = await verifyToken(token);
      const userId = Number(payload.sub || (payload as any).id);

      const {
        name,
        args = {},
        conversation_id,
      } = await c.req.json().catch(() => ({}) as any);
      const toolName = String(name || "").trim();
      if (!toolName) return c.json({ error: "Nom d'outil requis." }, 400);

      const sql = getDb();
      await ensureMAIConversations();
      const conv = await resolveOwnedConversation(sql, userId, conversation_id);
      if (conv.invalid) {
        return c.json({ error: "Conversation introuvable." }, 404);
      }
      const conversationId =
        conv.id || (await getOrCreateConversation(sql, userId));

      const reply = ` Très bien, je n'exécute pas l'outil « ${toolName}». Dites-moi si je peux faire autre chose pour vous.`;
      const record = makeToolCallRecord({
        args,
        name: toolName,
        status: "rejected",
      });
      let savedId: string | null = null;
      if (conversationId) {
        const finalized = await finalizePendingToolMessage(
          sql,
          conversationId,
          toolName,
          { reply, status: "rejected" }
        );
        if (finalized.id) {
          savedId = finalized.id;
        } else {
          const saved = await saveMAIMessage(
            sql,
            conversationId,
            "assistant",
            reply,
            { toolCalls: [record] }
          );
          savedId = saved?.id ? String(saved.id) : null;
        }
      }

      return c.json({
        conversation_id: conversationId || null,
        message_id: savedId,
        reply,
        success: true,
        toolCalls: [record],
      });
    } catch (err: any) {
      console.error("[Vibe API] mAI Tool Refused Error:", err);
      return c.json({ error: "Erreur lors du refus de l'outil." }, 500);
    }
  };
  registerMulti(
    "post",
    [
      "/api/vibe/mai/tool-refused",
      "/vibe/mai/tool-refused",
      "/v1/mai/tool-refused",
    ],
    handleMAIToolRefused
  );
}
