// @ts-nocheck
/**
 * Réponse mAI publique à la commande `/mai` en commentaire d'un post.
 * Extrait de `vibe-mai-chat.ts`.
 */
import {
  getTierMaiTokenLimit,
  getUserQuotaBoost,
  getWeekData,
} from "./config";
import { fetchOpenRouter } from "./openrouter-fetch";
import { reserveWeeklyTokens, settleWeeklyTokens } from "./vibe-mai-chat-quota";
import { buildPostContext, getOpenRouterKey } from "./vibe-mai-core";

/**
 * Réponse mAI à la commande /mai en commentaire: génération à partir du
 * contenu de la publication uniquement (sans historique de conversation),
 * modèle léger laguna, avec vérification et réservation atomique du quota
 * hebdomadaire avant l'appel fournisseur.
 *
 * Ce commentaire est public : il ne reçoit ni la mémoire du compte ni les
 * instructions personnalisées, qui resteraient lisibles par les autres.
 */
export async function generateMAICommentAnswer(
  sql: any,
  opts: { postId: string; question: string; requesterId: number }
): Promise<string | null> {
  const reservationState = {
    estimated: 0,
    settled: false,
    weekStartStr: "",
  };
  try {
    const userRows =
      await sql`SELECT tier FROM users WHERE id = ${opts.requesterId} LIMIT 1`;
    const tier = String(userRows[0]?.tier || "Free");
    const { weekStartStr } = getWeekData();
    reservationState.weekStartStr = weekStartStr;

    const [quotaRow, maiBoost] = await Promise.all([
      sql`SELECT tokens_used FROM weekly_usage WHERE user_id = ${opts.requesterId}::integer AND week_start = ${weekStartStr}::date LIMIT 1`.catch(
        () => [] as any[]
      ),
      getUserQuotaBoost(sql, opts.requesterId, "mai"),
    ]);
    const weeklyLimit = getTierMaiTokenLimit(tier) + maiBoost;
    const weeklyUsed = Number(quotaRow[0]?.tokens_used || 0);
    if (weeklyUsed >= weeklyLimit) {
      return null;
    }

    const context = await buildPostContext(sql, opts.postId, opts.requesterId);
    if (!context) return null;

    const openRouterApiKey = await getOpenRouterKey(sql, opts.requesterId);
    if (!openRouterApiKey) return null;

    const systemContent =
      "Tu es mAI, l'intelligence artificielle intégrée au réseau social Vibe. " +
      "Réponds en français, en un commentaire concis et utile (500 caractères maximum), " +
      "uniquement à partir du contenu de la publication fournie (texte, statistiques, commentaires). " +
      "Si l'information demandée ne s'y trouve pas, dis-le clairement. Pas de mise en forme lourde, un ou deux émojis maximum.";

    const userText = `${opts.question}\n\n${context.text}`;

    const estimated = Math.max(100, Math.ceil(userText.length / 4) + 150);
    const estimatedReservation = Math.min(estimated, weeklyLimit);
    const reservation = await reserveWeeklyTokens(
      sql,
      opts.requesterId,
      weekStartStr,
      estimatedReservation,
      weeklyLimit
    );
    if (!reservation.ok) {
      return null;
    }
    reservationState.estimated = estimatedReservation;

    let answer: string | null = null;
    let commentUsage: any = null;
    for (const candidate of [
      "poolside/laguna-xs-2.1:free",
      "nvidia/nemotron-3.5-lightning:free",
    ]) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20_000);
        try {
          const aiRes = await fetchOpenRouter(
            "https://openrouter.ai/api/v1/chat/completions",
            {
              body: JSON.stringify({
                messages: [
                  { content: systemContent, role: "system" },
                  { content: userText, role: "user" },
                ],
                model: candidate,
              }),
              headers: {
                Authorization: `Bearer ${openRouterApiKey}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://mai-officiel.vercel.app",
                "X-Title": "mAI Social Assistant",
              },
              method: "POST",
              signal: controller.signal,
            }
          );
          if (aiRes.ok) {
            const aiData = await aiRes.json();
            const textOutput = aiData.choices?.[0]?.message?.content;
            if (textOutput?.trim()) {
              answer = textOutput.trim();
              commentUsage = aiData.usage || null;
              break;
            }
          }
        } finally {
          clearTimeout(timeout);
        }
      } catch (e) {
        console.warn(
          `[mAI /mai] Erreur sur ${candidate}, essai du suivant...`,
          e
        );
      }
    }
    if (!answer) {
      if (reservationState.estimated > 0 && !reservationState.settled) {
        try {
          await settleWeeklyTokens(
            sql,
            opts.requesterId,
            weekStartStr,
            -reservationState.estimated
          );
          reservationState.settled = true;
        } catch (refundErr) {
          console.error(
            "[mAI /mai] Restitution quota impossible après échec fournisseur:",
            refundErr
          );
        }
      }
      return null;
    }

    // Règlement du delta sur la consommation réelle (parité avec le chat mAI).
    const tokensUsed = Number(
      commentUsage?.total_tokens ||
        Math.max(100, Math.ceil(((userText || "").length + answer.length) / 4))
    );
    if (reservationState.estimated > 0 && !reservationState.settled) {
      try {
        await settleWeeklyTokens(
          sql,
          opts.requesterId,
          weekStartStr,
          tokensUsed - reservationState.estimated
        );
        reservationState.settled = true;
      } catch (settleErr) {
        console.error("[mAI /mai] Règlement du quota impossible:", settleErr);
      }
    }

    return answer.slice(0, 800);
  } catch (err) {
    if (reservationState.estimated > 0 && !reservationState.settled) {
      try {
        await settleWeeklyTokens(
          sql,
          opts.requesterId,
          reservationState.weekStartStr,
          -reservationState.estimated
        );
        reservationState.settled = true;
      } catch (refundErr) {
        console.error(
          "[mAI /mai] Restitution quota impossible en erreur:",
          refundErr
        );
      }
    }
    console.warn("[mAI /mai] generateMAICommentAnswer:", (err as any)?.message);
    return null;
  }
}
