import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { invalidateSettingsCache } from "@/lib/account/settings-cache";
import {
  CometImageError,
  generateCometImage,
} from "@/lib/ai/catalog/comet-image-client";
import { resolveCometImageModelForRequest } from "@/lib/ai/catalog/media-models";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { resolveEffectiveUserTier } from "@/lib/chat/auth";
import {
  confirmImageGenerationReservation,
  releaseImageGenerationReservation,
  reserveDailyImageQuota,
} from "@/lib/db/queries/generations";
import { createDevNoAiImageDataUrl } from "@/lib/dev/mock-ai";
import { isDevNoAiEnabled } from "@/lib/dev/preview";
import { persistGeneratedImage } from "@/lib/images/storage";
import { sniffImageMime } from "@/lib/net/fetch-image";
import { getTierImageDailyLimit } from "@/lib/plans/tier-limits";
import { safeFetchBuffer } from "@/lib/web/safe-fetch";

const IMAGE_DIMENSION_DEFAULT = 1024;
const IMAGE_DIMENSION_MIN = 64;
const IMAGE_DIMENSION_MAX = 4096;
const IMAGE_UPSTREAM_TIMEOUT_MS = 120_000;
const GENERATED_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
// En dessous de cette taille, aucun PNG/JPEG/WebP/GIF réel ne peut exister :
// c'est le signe d'un base64 tronqué ou d'un payload texte/HTML.
const GENERATED_IMAGE_MIN_BYTES = 64;
const GENERATED_IMAGE_TIMEOUT_MS = 15_000;
const GENERATED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];
const UPSTREAM_FETCH_TYPES = [
  ...GENERATED_IMAGE_TYPES,
  "application/octet-stream",
  "binary/octet-stream",
];

/**
 * Télécharge (ou décode) l'image produite, puis la dépose sur notre stockage.
 *
 * L'URL du fournisseur est signée et expire : la conserver reviendrait à
 * enregistrer une image qui ne s'affiche qu'une fois. Renvoie `null` si les
 * octets sont indisponibles — l'appelant libère alors la réservation de quota
 * et renvoie une erreur (persistance bloquante).
 */
type PersistImageBytesResult =
  | { ok: true; url: string }
  | { ok: false; reason: "invalid_image" | "storage" | "upstream" };

async function persistImageBytes(params: {
  base64?: string;
  url?: string;
  userId: string;
}): Promise<PersistImageBytesResult> {
  let bytes: Uint8Array | null = null;
  let contentType = "image/png";

  if (params.base64) {
    // Un base64 sans MIME connu ne devient JAMAIS `image/png` par défaut :
    // les octets doivent prouver leur format. Un payload texte/HTML était
    // sinon persisté et re-servi comme une image.
    const decoded = Buffer.from(params.base64, "base64");
    if (
      decoded.byteLength < GENERATED_IMAGE_MIN_BYTES ||
      decoded.byteLength > GENERATED_IMAGE_MAX_BYTES
    ) {
      logError("Image générée : base64 de taille invalide", {
        bytes: decoded.byteLength,
      });
      return { ok: false, reason: "invalid_image" };
    }
    const sniffed = sniffImageMime(new Uint8Array(decoded));
    if (!sniffed || !GENERATED_IMAGE_TYPES.includes(sniffed)) {
      logError("Image générée : base64 non reconnu comme image raster", {
        bytes: decoded.byteLength,
      });
      return { ok: false, reason: "invalid_image" };
    }
    bytes = new Uint8Array(decoded);
    contentType = sniffed;
  } else if (params.url) {
    const fetched = await safeFetchBuffer(params.url, {
      allowedContentTypes: UPSTREAM_FETCH_TYPES,
      maxBytes: GENERATED_IMAGE_MAX_BYTES,
      timeoutMs: GENERATED_IMAGE_TIMEOUT_MS,
    });
    if (!fetched.ok) {
      // L'URL porte une signature : seul le statut est journalisé.
      logError("Image générée : téléchargement amont impossible", {
        error: fetched.error,
        status: fetched.status,
      });
      return { ok: false, reason: "upstream" };
    }
    bytes = new Uint8Array(fetched.buffer);
    // Le Content-Type amont ne remplace pas la signature binaire : un 200
    // `image/png` transportant du HTML restait accepté par l'ancien repli.
    const sniffed = sniffImageMime(bytes);
    if (!sniffed || !GENERATED_IMAGE_TYPES.includes(sniffed)) {
      logError("Image générée : octets amont non reconnus comme image", {
        contentType:
          fetched.contentType.split(";")[0]?.trim().toLowerCase() || "inconnu",
      });
      return { ok: false, reason: "invalid_image" };
    }
    contentType = sniffed;
  }

  if (!bytes) {
    return { ok: false, reason: "invalid_image" };
  }

  const stored = await persistGeneratedImage({
    buffer: bytes,
    contentType,
    userId: params.userId,
  });
  if (!stored.ok) {
    logError("Image générée : stockage durable indisponible", {
      reason: stored.reason,
    });
    return {
      ok: false,
      reason: stored.reason === "invalid_image" ? "invalid_image" : "storage",
    };
  }
  return { ok: true, url: stored.url };
}

// Dimension tolérante : absente, nulle ou vide → valeur par défaut ; sinon un
// entier borné (le navigateur n'impose aucune taille à l'amont).
const dimensionSchema = z.preprocess(
  (value) =>
    value === null || value === undefined || value === "" ? undefined : value,
  z.coerce
    .number()
    .int()
    .min(IMAGE_DIMENSION_MIN)
    .max(IMAGE_DIMENSION_MAX)
    .default(IMAGE_DIMENSION_DEFAULT)
);

const imageRequestSchema = z.object({
  height: dimensionSchema,
  model: z.string().trim().max(120).nullish(),
  negative_prompt: z.string().trim().max(2000).nullish(),
  prompt: z.string().trim().min(1).max(4000),
  width: dimensionSchema,
});

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    // Session vérifiée obligatoire avant tout appel payé avec la clé plateforme.
    const token = await getMaiSessionToken();
    const auth = await requireUser(token ?? undefined);
    if (!auth) {
      return errorResponse("auth_required");
    }
    const { user, userId } = auth;

    const limited = await enforceApiRateLimit({
      action: "image_generation",
      request: req,
      userId,
    });
    if (limited) {
      return limited;
    }

    const bodyResult = await readBoundedJsonBody(
      req,
      BODY_LIMITS.STANDARD_CRUD,
      {
        fallbackOnInvalidJson: null,
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = imageRequestSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message:
          "Requête invalide : description obligatoire (4000 caractères max) et dimensions entre 64 et 4096 px.",
      });
    }
    const { height, prompt, width } = parsed.data;
    if (isDevNoAiEnabled()) {
      const mockUrl = createDevNoAiImageDataUrl({
        height,
        modelId: parsed.data.model || "dev-no-ai",
        prompt,
        width,
      });
      return NextResponse.json({
        data: [{ url: mockUrl }],
      });
    }
    const resolvedModel = await resolveCometImageModelForRequest({
      allowLegacyFallback: true,
      requestedModel: parsed.data.model,
    });
    if (!resolvedModel.ok) {
      const apiCode =
        resolvedModel.status === 503
          ? "service_unavailable"
          : resolvedModel.status === 404
            ? "not_found"
            : "invalid_request";
      return errorResponse(apiCode, {
        details: { reason: resolvedModel.code },
        message: resolvedModel.message,
        status: resolvedModel.status,
      });
    }
    const model = resolvedModel.model.id;
    const negativePrompt = parsed.data.negative_prompt || undefined;

    const cometKey = process.env.COMET_API_KEY?.trim();
    if (!cometKey) {
      return errorResponse("service_unavailable", {
        message: "Génération d'image indisponible pour le moment.",
      });
    }

    const tierResult = await resolveEffectiveUserTier(user);
    if (!tierResult.ok) {
      return tierResult.response;
    }
    // Réservation atomique et verrouillée du quota journalier AVANT l'appel
    // externe (BUG-001 & BUG-003) : protège contre la concurrence et empêche
    // tout contournement si l'écriture post-génération échoue.
    const dailyLimit = getTierImageDailyLimit(tierResult.tier);
    const reservation = await reserveDailyImageQuota({
      dailyLimit,
      height,
      model,
      negativePrompt,
      prompt,
      userId,
      userKeys: [user.id, user.email],
      width,
    });
    if (!reservation.ok) {
      return errorResponse("quota_exceeded", {
        details: { limit: reservation.limit, used: reservation.used },
        message: `Votre quota journalier de génération d'images est épuisé (${reservation.used}/${reservation.limit} images). Réinitialisation à minuit UTC.`,
      });
    }
    if (token) {
      invalidateSettingsCache(token);
    }

    const releaseReservation = async () => {
      try {
        await releaseImageGenerationReservation({
          reservationId: reservation.reservationId,
          usageDate: reservation.usageDate,
          userId,
          userKeys: [user.id, user.email],
        });
        if (token) {
          invalidateSettingsCache(token);
        }
      } catch (releaseErr) {
        logError("Erreur libération réservation quota image", releaseErr);
      }
    };

    let first: { b64_json?: string; url?: string };
    try {
      first = await generateCometImage({
        apiKey: cometKey,
        height,
        modelId: model,
        prompt,
        signal: AbortSignal.timeout(IMAGE_UPSTREAM_TIMEOUT_MS),
        width,
      });
    } catch (genErr) {
      await releaseReservation();
      // Le détail de l'erreur amont reste dans les journaux, jamais côté client.
      logError("Erreur amont génération d'image (CometAPI)", {
        body: genErr instanceof Error ? genErr.message : String(genErr),
        model,
        status: genErr instanceof CometImageError ? genErr.status : undefined,
      });
      return errorResponse("upstream_error", {
        message: "Le fournisseur d'images a renvoyé une erreur. Réessayez.",
      });
    }
    const rawImage = first.url || first.b64_json || "";
    if (!rawImage) {
      await releaseReservation();
      return errorResponse("upstream_error", {
        message: "Aucune image retournée par le fournisseur.",
      });
    }

    // L'URL du fournisseur est signée et expire (10 minutes chez Black Forest
    // Labs) : on télécharge l'octet MAINTENANT, puis on le re-sert depuis notre
    // stockage. Une image dont seule l'URL serait conservée ne s'afficherait
    // qu'une fois, et serait de toute façon refusée par la CSP `img-src`.
    //
    // La persistance est BLOQUANTE : si les octets ne peuvent pas être déposés
    // sur le stockage objet, on libère la réservation de quota et on renvoie une
    // erreur. On ne confirme JAMAIS une ligne avec une URL signée de repli —
    // ainsi toute image présente dans l'historique est durable et liée au compte.
    let persisted: PersistImageBytesResult | null = null;
    try {
      persisted = await persistImageBytes({
        base64: first.b64_json,
        url: first.url,
        userId,
      });
    } catch (persistErr) {
      logError("Image générée : persistance impossible", persistErr);
    }
    if (!persisted?.ok) {
      await releaseReservation();
      // Le fournisseur a répondu, mais ses octets ne sont pas une image
      // exploitable : c'est une anomalie AMONT (502), pas une panne de notre
      // stockage — et rien n'a été persisté.
      if (
        persisted &&
        (persisted.reason === "invalid_image" ||
          persisted.reason === "upstream")
      ) {
        return errorResponse("upstream_error", {
          message: "Le fournisseur a renvoyé une image illisible. Réessayez.",
          status: 502,
        });
      }
      return errorResponse("service_unavailable", {
        message:
          "Le stockage de l'image est momentanément indisponible. Réessayez dans un instant.",
      });
    }
    const imageUrl = persisted.url;

    // Confirmation de la réservation existante : `mai_daily_image_usage` a déjà
    // comptabilisé l'unité sur le jour UTC de réservation. Même si la mise à
    // jour de l'historique échoue ou ne touche aucune ligne après livraison,
    // le quota reste compté et l'anomalie est journalisée (BUG-07).
    try {
      const confirmation = await confirmImageGenerationReservation({
        imageUrl,
        reservationId: reservation.reservationId,
        userId,
      });
      if (!confirmation?.confirmed) {
        logError(
          "Image livrée mais confirmation d'historique introuvable (quota maintenu)",
          {
            reservationId: reservation.reservationId,
            usageDate: reservation.usageDate,
            userId,
          }
        );
      }
      if (token) {
        invalidateSettingsCache(token);
      }
    } catch (dbErr) {
      logError(
        "Erreur confirmation réservation image en base après livraison (quota maintenu)",
        {
          error: dbErr instanceof Error ? dbErr.message : String(dbErr),
          reservationId: reservation.reservationId,
          usageDate: reservation.usageDate,
          userId,
        }
      );
    }

    // Projection minimale : l'URL renvoyée est celle que la galerie
    // enregistrera et que l'aperçu affichera — jamais une URL signée tierce.
    return NextResponse.json({
      data: [{ url: imageUrl }],
    });
  } catch (err) {
    logError("Erreur génération d'image", err);
    return errorResponse("internal_error", {
      message: "Erreur lors de la génération de l'image.",
    });
  }
}
