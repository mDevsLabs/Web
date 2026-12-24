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

/**
 * POST /api/webhooks/connectors/[provider]
 * Point d'entrée webhook unifié (GitHub & Vercel), fail-closed sur la signature.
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
