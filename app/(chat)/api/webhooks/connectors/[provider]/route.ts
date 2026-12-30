import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import {
  BODY_LIMITS,
  payloadTooLargeResponse,
  readBoundedBody,
} from "@/lib/api/bounded-body";
import { errorResponse, logError } from "@/lib/api/error-response";
import {
  verifyGitHubWebhookSignature,
  verifyVercelWebhookSignature,
} from "@/lib/connectors/webhooks/verify";

// SEC-41 : anti-replay sur les livraisons webhook (TTL 24h, borne mémoire stricte).
const WEBHOOK_REPLAY_TTL_MS = 24 * 60 * 60 * 1000;
const WEBHOOK_REPLAY_MAX_ENTRIES = 10_000;
const seenDeliveries = new Map<string, number>();

function markDeliverySeen(deliveryKey: string, now = Date.now()): boolean {
  const existing = seenDeliveries.get(deliveryKey);
  if (existing !== undefined && now < existing) {
    return true;
  }
  if (seenDeliveries.size >= WEBHOOK_REPLAY_MAX_ENTRIES) {
    for (const [key, expiresAt] of seenDeliveries) {
      if (now >= expiresAt) seenDeliveries.delete(key);
    }
    if (seenDeliveries.size >= WEBHOOK_REPLAY_MAX_ENTRIES) {
      const oldest = seenDeliveries.keys().next().value;
      if (oldest !== undefined) seenDeliveries.delete(oldest);
    }
  }
  seenDeliveries.set(deliveryKey, now + WEBHOOK_REPLAY_TTL_MS);
  return false;
}

/**
 * POST /api/webhooks/connectors/[provider]
 * Point d'entrée webhook unifié (GitHub & Vercel), fail-closed sur la signature
 * et dédupliqué contre le rejeu (SEC-41).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  // Lecture bornée pendant le streaming (Content-Length + chunked), avant HMAC et parse.
  const lecture = await readBoundedBody(request, BODY_LIMITS.IMPORT_OR_WEBHOOK);
  if (!lecture.ok) {
    if (lecture.reason === "too_large") {
      return payloadTooLargeResponse("Charge utile trop volumineuse.");
    }
    return errorResponse("invalid_request", {
      message: "Corps de requête illisible.",
    });
  }
  const rawBody = lecture.text;

  try {
    if (provider === "github") {
      const ok = verifyGitHubWebhookSignature({
        rawBody,
        signatureHeader: request.headers.get("x-hub-signature-256"),
      });
      if (!ok) {
        return errorResponse("access_denied", {
          message: "Signature webhook invalide.",
          status: 401,
        });
      }
      const deliveryId =
        request.headers.get("x-github-delivery")?.trim() ||
        createHash("sha256").update(rawBody, "utf8").digest("hex");
      if (markDeliverySeen(`github:${deliveryId}`)) {
        return NextResponse.json({ ok: true, outcome: "duplicate_ignored" });
      }
      const eventName = request.headers.get("x-github-event") ?? "";
      const payload = JSON.parse(rawBody || "{}") as Record<string, unknown>;
      const { handleGitHubWebhookEvent } = await import(
        "@/lib/connectors/github/webhook"
      );
      const outcome = await handleGitHubWebhookEvent({ eventName, payload });
      return NextResponse.json({ ok: true, outcome });
    }

    if (provider === "vercel") {
      const ok = verifyVercelWebhookSignature({
        rawBody,
        signatureHeader: request.headers.get("x-vercel-signature"),
      });
      if (!ok) {
        return errorResponse("access_denied", {
          message: "Signature webhook invalide.",
          status: 401,
        });
      }
      const deliveryId =
        request.headers.get("x-vercel-id")?.trim() ||
        createHash("sha256").update(rawBody, "utf8").digest("hex");
      if (markDeliverySeen(`vercel:${deliveryId}`)) {
        return NextResponse.json({ ok: true, outcome: "duplicate_ignored" });
      }
      const payload = JSON.parse(rawBody || "{}") as Record<string, unknown>;
      const { handleVercelWebhookEvent } = await import(
        "@/lib/connectors/vercel/webhook"
      );
      const outcome = await handleVercelWebhookEvent({ payload });
      return NextResponse.json({ ok: true, outcome });
    }

    return errorResponse("not_found", { message: "Webhook non supporté." });
  } catch (error) {
    logError(`POST /api/webhooks/connectors/${provider}`, error);
    return errorResponse("internal_error", {
      message: "Erreur de traitement webhook.",
    });
  }
}
