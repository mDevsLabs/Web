import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { openSignedDeviceEventStream } from "@/lib/code/remote-relay";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";

export const maxDuration = 60;
// Rotation préventive avant le délai maximal HTTP afin de permettre une
// reconnexion transparente côté navigateur avec `Last-Event-ID`.
const STREAM_ROTATE_MS = 52_000;

/**
 * GET /api/code/remote/runs/[id]/stream?chatId=...&lastEventId=...
 * Proxy SSE quasi direct : relaie les événements de l'appareil sans jamais
 * exposer l'URL du tunnel au navigateur. Supporte `Last-Event-ID` (en-tête
 * ou paramètre de requête) pour reprise sans perte.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (!auth) {
    return unauthorizedResponse();
  }

  const gate = await requireRemoteControlAccess({
    requireLiveView: true,
    user: auth.user,
    userId: auth.userId,
  });
  if (!gate.allowed) {
    return gate.response;
  }

  const { id: runId } = await context.params;
  const { searchParams } = new URL(request.url);
  const chatId = searchParams.get("chatId")?.trim();
  const epoch = searchParams.get("epoch")?.trim() ?? null;
  const lastEventId =
    request.headers.get("last-event-id") ??
    searchParams.get("lastEventId")?.trim() ??
    null;

  if (!chatId) {
    return errorResponse("invalid_request", {
      message: "Paramètre `chatId` requis.",
    });
  }

  try {
    const db = await dbReady();
    const [conv] = await db
      .select({
        executionDeviceId: chat.executionDeviceId,
        executionTarget: chat.executionTarget,
      })
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, auth.userId)))
      .limit(1);

    if (conv?.executionTarget !== "device" || !conv.executionDeviceId) {
      return errorResponse("not_found", {
        message: "Conversation distante introuvable.",
        status: 404,
      });
    }

    const upstreamController = new AbortController();
    const onAbort = () => upstreamController.abort();
    request.signal.addEventListener("abort", onAbort, { once: true });

    const opened = await openSignedDeviceEventStream({
      deviceId: conv.executionDeviceId,
      epoch,
      lastEventId,
      runId,
      signal: upstreamController.signal,
      userId: auth.userId,
    });

    if (!opened.ok) {
      request.signal.removeEventListener("abort", onAbort);
      return errorResponse("service_unavailable", {
        details: { code: opened.code },
        message: opened.message,
        status: opened.status,
      });
    }

    const encoder = new TextEncoder();
    const upstreamReader = opened.upstream.body?.getReader();
    let rotated = false;

    const stream = new ReadableStream({
      async start(controller) {
        if (!upstreamReader) {
          controller.enqueue(
            encoder.encode(
              `event: device_disconnected\ndata: ${JSON.stringify({ message: "Appareil déconnecté : état partiel conservé." })}\n\n`
            )
          );
          controller.close();
          request.signal.removeEventListener("abort", onAbort);
          return;
        }
        const rotateTimer = setTimeout(() => {
          rotated = true;
          try {
            controller.enqueue(
              encoder.encode(
                `event: stream_rotate\ndata: ${JSON.stringify({ reason: "window_refresh" })}\n\n`
              )
            );
          } catch {
            // Flux déjà fermé.
          }
          upstreamController.abort();
        }, STREAM_ROTATE_MS);

        try {
          while (true) {
            const { done, value } = await upstreamReader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
        } catch {
          if (!rotated && !request.signal.aborted) {
            controller.enqueue(
              encoder.encode(
                `event: device_disconnected\ndata: ${JSON.stringify({ message: "Connexion interrompue avec l'appareil : reconnexion en cours." })}\n\n`
              )
            );
          }
        } finally {
          clearTimeout(rotateTimer);
          request.signal.removeEventListener("abort", onAbort);
          try {
            controller.close();
          } catch {
            // Flux déjà fermé.
          }
        }
      },
      cancel() {
        upstreamController.abort();
        upstreamReader?.cancel().catch(() => undefined);
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    logError("GET /api/code/remote/runs/[id]/stream", error);
    return errorResponse("internal_error", {
      message: "Impossible d'ouvrir le flux en direct de cet appareil.",
    });
  }
}
