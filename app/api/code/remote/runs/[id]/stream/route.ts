import { and, eq } from "drizzle-orm";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { requireRemoteControlAccess } from "@/lib/code/remote-gate";
import { openSignedDeviceEventStream } from "@/lib/code/remote-relay";
import { dbReady } from "@/lib/db/queries/connection";
import { chat } from "@/lib/db/schema";

export const maxDuration = 60;

/**
 * GET /api/code/remote/runs/[id]/stream?chatId=...
 * Proxy SSE quasi direct (CLI-D10 / SEC-4) : relaie les événements de
 * l'appareil via OpenTunnel sans jamais exposer l'URL du tunnel au navigateur.
 * Supporte `Last-Event-ID` pour reprise après fermeture d'onglet.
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
  if (!chatId) {
    return errorResponse("invalid_request", {
      message: "Paramètre `chatId` requis.",
    });
  }

  try {
    const db = await dbReady();
    const [conv] = await db
      .select()
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.userId, auth.userId)))
      .limit(1);

    if (conv?.executionTarget !== "device" || !conv.executionDeviceId) {
      return errorResponse("not_found", {
        message: "Conversation distante introuvable.",
        status: 404,
      });
    }

    const opened = await openSignedDeviceEventStream({
      deviceId: conv.executionDeviceId,
      lastEventId: request.headers.get("last-event-id"),
      runId,
      signal: request.signal,
      userId: auth.userId,
    });

    if (!opened.ok) {
      return errorResponse("service_unavailable", {
        details: { code: opened.code },
        message: opened.message,
        status: opened.status,
      });
    }

    const encoder = new TextEncoder();
    const upstreamReader = opened.upstream.body?.getReader();

    const stream = new ReadableStream({
      async start(controller) {
        if (!upstreamReader) {
          controller.enqueue(
            encoder.encode(
              `event: device_disconnected\ndata: ${JSON.stringify({ message: "Appareil déconnecté : état partiel conservé." })}\n\n`
            )
          );
          controller.close();
          return;
        }
        try {
          while (true) {
            const { done, value } = await upstreamReader.read();
            if (done) break;
            if (value) controller.enqueue(value);
          }
        } catch {
          // RUN-3 : échec honnête si l'appareil disparaît en cours de run.
          controller.enqueue(
            encoder.encode(
              `event: device_disconnected\ndata: ${JSON.stringify({ message: "L'appareil a perdu la connexion en cours de run. L'état partiel est conservé." })}\n\n`
            )
          );
        } finally {
          controller.close();
        }
      },
      cancel() {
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
