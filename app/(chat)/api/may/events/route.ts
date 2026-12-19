import { requireMayAccess } from "@/lib/may/access";
import { subscribeMayRealtimeEvents } from "@/lib/may/realtime";

export const maxDuration = 60;

/**
 * GET /api/may/events — Flux SSE temps réel pour synchroniser le fil May
 * entre plusieurs appareils (messages proactifs, réactions, épingles,
 * approbations). Repli automatique côté client sur polling SWR adaptatif.
 */
export async function GET(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: true });
  if (!access.allowed) {
    return access.response;
  }

  const { userId } = access.context;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (eventName: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
            )
          );
        } catch {
          closed = true;
        }
      };

      send("connected", { ok: true, timestamp: new Date().toISOString() });

      const unsubscribe = await subscribeMayRealtimeEvents(userId, (evt) => {
        send("may", evt);
      });

      const heartbeat = setInterval(() => {
        send("ping", { ts: Date.now() });
      }, 20_000);

      // Fermeture propre avant timeout serverless (55 s) pour reconnexion SSE native
      const maxLifetime = setTimeout(async () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        await unsubscribe();
        try {
          controller.close();
        } catch {}
      }, 55_000);

      request.signal.addEventListener("abort", () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clearTimeout(maxLifetime);
        void unsubscribe();
        try {
          controller.close();
        } catch {}
      });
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
}
