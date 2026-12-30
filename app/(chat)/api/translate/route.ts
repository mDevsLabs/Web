import { generateText } from "ai";
import { z } from "zod";
import { getUtilityModel } from "@/lib/ai/providers";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { getMaiSessionToken, getMaiUser } from "@/lib/auth/session";
import {
  reserveWeeklyTokenQuota,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { estimateTranslationReservationTokens } from "@/lib/chat/quota-estimate";
import { recordTokenUsage } from "@/lib/db/queries";
import { isDevNoAiEnabled } from "@/lib/dev/preview";
import {
  DEFAULT_TRANSLATION_TARGET,
  normalizeTranslationTarget,
  TRANSLATION_TARGET_CODE_LIST,
  translationTargetLabel,
} from "@/lib/i18n/languages";

// Traduction d'une réponse de l'IA.
//
// Deux moteurs, un seul point d'entrée. DeepL (appel direct via `DEEPL_API_KEY`)
// est le moteur nominal : rapide, déterministe, et mis en cache côté serveur.
// devienne pas un bouton mort quand une clé DeepL tombe — il est facturé
// comme n'importe quel appel de modèle, quota compris.
//
// Pourquoi le repli est ici et pas dans le backend : `MAIAgentFleet` résout la
// clé et le modèle par `Number(userId)` sur la table `users` du réseau social
// Vibe. Pour un utilisateur mAI Web (UUID) il renvoie `null` : le repli
// serait mort-né. Ici on possède le modèle, le forfait et la comptabilité.

const translateSchema = z.object({
  targetLang: z.string().min(2).max(10).optional(),
  text: z.string().min(1).max(20_000),
});

/**
 * Consigne du repli mAI.
 *
 * Volontairement sans JSON : une réponse JSON fait échouer la traduction sur
 * une seule accolade mal échappée, alors qu'un texte brut n'échoue jamais. Le
 * modèle ne doit rien invoker, rien chercher : uniquement rendre un texte.
 */
function fallbackSystemPrompt(targetLang: string): string {
  return [
    "Tu es un moteur de traduction. Tu traduis le texte fourni, et rien d'autre.",
    "",
    "RÈGLES",
    `- Traduis intégralement en ${translationTargetLabel(targetLang)}.`,
    "- Le texte est la sortie d'une IA de conversation : conserve sa structure,",
    "  ses listes, ses titres et sa mise en forme d'origine.",
    "- Conserve tels quels les hashtags, mentions @, liens, chemins de fichiers,",
    "  identifiants, noms propres de produits et fragments de code.",
    "- Ne commente pas la traduction, ne l'introduis pas, ne l'entoure pas de",
    "  guillemets. Renvoie uniquement le texte traduit.",
  ].join("\n");
}

type TranslateResult = {
  cached: boolean;
  detectedLanguage: string;
  provider: string;
  sameLanguage: boolean;
  targetLang: string;
  translation: string;
};

export async function POST(request: Request) {
  const user = await getMaiUser();
  if (!user) {
    return errorResponse("auth_required", {
      message: "Non authentifié. Veuillez vous connecter.",
    });
  }
  const sessionToken = await getMaiSessionToken();
  if (!sessionToken) {
    return errorResponse("auth_required", {
      message: "Session expirée. Veuillez vous reconnecter.",
    });
  }

  let targetLang: string;
  let text: string;
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.RICH_CONTENT
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = translateSchema.parse(bodyResult.data);
    targetLang =
      normalizeTranslationTarget(parsed.targetLang) ??
      DEFAULT_TRANSLATION_TARGET;
    text = parsed.text;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    return errorResponse("invalid_request", {
      message: "Requête de traduction illisible.",
    });
  }

  try {
    if (isDevNoAiEnabled()) {
      const result: TranslateResult = {
        cached: false,
        detectedLanguage: "fr",
        provider: "dev-no-ai",
        sameLanguage: false,
        targetLang,
        translation: `[Mode Dev · ${targetLang.toUpperCase()}] ${text}`,
      };
      return Response.json(result, { status: 200 });
    }

    // ── Moteur nominal : DeepL direct si clé configurée ────────────────────
    const deeplKey = process.env.DEEPL_API_KEY;
    if (deeplKey) {
      try {
        const deeplHost = deeplKey.endsWith(":fx")
          ? "https://api-free.deepl.com"
          : "https://api.deepl.com";
        const res = await fetch(`${deeplHost}/v2/translate`, {
          body: JSON.stringify({
            target_lang: targetLang.toUpperCase(),
            text: [text],
          }),
          headers: {
            Authorization: `DeepL-Auth-Key ${deeplKey}`,
            "Content-Type": "application/json",
          },
          method: "POST",
        });
        if (res.ok) {
          const data = (await res.json()) as any;
          const translation = data.translations?.[0]?.text;
          const detectedLanguage =
            data.translations?.[0]?.detected_source_language?.toLowerCase() ||
            "";
          if (translation) {
            const result: TranslateResult = {
              cached: false,
              detectedLanguage,
              provider: "deepl",
              sameLanguage:
                detectedLanguage.toUpperCase() === targetLang.toUpperCase(),
              targetLang,
              translation,
            };
            return Response.json(result, { status: 200 });
          }
        }
      } catch {
        // Fallback vers l'IA
      }
    }

    // ── Repli mAI ─────────────────────────────────────────────────────────
    // Le repli consomme OpenRouter directement : vérifier le forfait et le
    // quota hebdomadaire en base avant l'appel modèle (S-01).
    const translateUserId = user.id || user.email;
    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    const quotaReservation = await reserveWeeklyTokenQuota({
      reserveTokens: estimateTranslationReservationTokens(text),
      resetAt: user.resetAt,
      tier: tierResult.tier,
      tokensUsedHint: user.tokensUsed,
      userId: translateUserId,
    });
    if (quotaReservation.response) {
      return quotaReservation.response;
    }

    let quotaSettled = false;
    let translated: string | undefined;
    let usage: Awaited<ReturnType<typeof generateText>>["usage"] | undefined;
    try {
      const model = await getUtilityModel({
        sessionToken,
        tier: tierResult.tier,
        userId: translateUserId,
      });

      const generated = await generateText({
        model,
        prompt: text,
        system: fallbackSystemPrompt(targetLang),
      });
      translated = generated.text;
      usage = generated.usage;
    } finally {
      if (!quotaSettled && translated === undefined) {
        await quotaReservation.release();
      }
    }

    const translation = String(translated ?? "").trim();
    if (!translation) {
      await quotaReservation.release();
      return errorResponse("upstream_error", {
        message: "Traduction vide. Réessayez dans un instant.",
      });
    }

    const totalTokens = usage?.totalTokens ?? 0;
    if (totalTokens > 0) {
      // Même comptabilité qu'une conversation : le repli consomme du quota.
      const debitResult = await recordTokenUsage({
        inputTokens: usage?.inputTokens ?? 0,
        model: "translation-fallback",
        outputTokens: usage?.outputTokens ?? 0,
        reservedTokens: quotaReservation.reservedTokens,
        totalTokens,
        userEmail: user.email,
        userId: user.id || user.email,
        weekStart: quotaReservation.weekStart,
      });
      if (debitResult && debitResult.ok === false) {
        quotaReservation.markUnreconciled?.();
        quotaSettled = true;
        logError(
          "Échec d'enregistrement de l'usage (traduction)",
          new Error(debitResult.reason)
        );
      } else {
        quotaReservation.markCommitted();
        quotaSettled = true;
      }
    } else {
      await quotaReservation.release();
    }

    const result: TranslateResult = {
      // Aucun cache de repli : DeepL garde le sien par empreinte, et dupliquer
      // le stockage pour une panne intermittente n'en vaut pas la peine.
      cached: false,
      detectedLanguage: "",
      provider: "mai",
      // Sans détection fiable, on ne prétend pas que c'est déjà traduit : le
      // texte peut être dans n'importe quelle langue.
      sameLanguage: false,
      targetLang,
      translation,
    };
    return Response.json(result, { status: 200 });
  } catch (error) {
    logError("Erreur de traduction", error);
    return errorResponse("upstream_error", {
      message:
        "Traduction indisponible pour le moment. Réessayez dans quelques instants.",
    });
  }
}

/** Liste des cibles acceptées, pour que l'interface ne se désynchronise jamais
 *  du validateur serveur. */
export async function GET() {
  return Response.json({
    defaultTarget: DEFAULT_TRANSLATION_TARGET,
    targets: TRANSLATION_TARGET_CODE_LIST,
  });
}
