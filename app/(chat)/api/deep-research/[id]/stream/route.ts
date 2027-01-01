import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { buildDeepResearchStreamSignature } from "@/lib/research/live-activity";
import {
  getDeepResearchJobChangeStamp,
  getDeepResearchJobDTO,
} from "@/lib/research/store";

// Repli progressif (Fluid CPU) : réactif lorsqu'un changement survient,
// puis espacé jusqu'à 5 s quand la tâche progresse en silence.
const POLL_DELAYS_MS = [1000, 2000, 4000, 5000] as const;

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * GET /api/deep-research/[id]/stream — Flux SSE léger de progression.
 * Se ferme automatiquement après l'état terminal ou 45 s (le client bascule
 * sur une reconnexion SSE / SWR sans bloquer de connexion longue).
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireUser();
  if (!session) return unauthorizedResponse();
  const { id } = await params;

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  const terminal = new Set(["completed", "partial", "cancelled", "failed"]);
  const streamAbort = new AbortController();
  const onRequestAbort = () => streamAbort.abort();
  request.signal.addEventListener("abort", onRequestAbort, { once: true });

  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      streamAbort.abort();
    },
    async start(controller) {
      let lastStamp = "";
      let lastSignature = "";
      let idleStep = 0;
      const send = (chunk: string) => {
        if (streamAbort.signal.aborted) {
          return false;
        }
        try {
          controller.enqueue(encoder.encode(chunk));
          return true;
        } catch {
          streamAbort.abort();
          return false;
        }
      };

      try {
        while (!streamAbort.signal.aborted && Date.now() - startedAt < 45_000) {
          const change = await getDeepResearchJobChangeStamp({
            jobId: id,
            userId: session.userId,
          });
          if (streamAbort.signal.aborted) {
            break;
          }
          if (!change) {
            send(`data: ${JSON.stringify({ error: "not_found" })}\n\n`);
            break;
          }

          if (change.stamp === lastStamp) {
            idleStep = Math.min(idleStep + 1, POLL_DELAYS_MS.length - 1);
            if (terminal.has(change.status)) {
              break;
            }
            await sleepWithAbort(POLL_DELAYS_MS[idleStep], streamAbort.signal);
            continue;
          }

          lastStamp = change.stamp;
          const job = await getDeepResearchJobDTO({
            jobId: id,
            userId: session.userId,
          });
          if (streamAbort.signal.aborted) {
            break;
          }
          if (!job) {
            send(`data: ${JSON.stringify({ error: "not_found" })}\n\n`);
            break;
          }
          const signature = buildDeepResearchStreamSignature(job);
          if (signature === lastSignature) {
            idleStep = Math.min(idleStep + 1, POLL_DELAYS_MS.length - 1);
          } else {
            lastSignature = signature;
            idleStep = 0;
            if (!send(`data: ${JSON.stringify({ job })}\n\n`)) {
              break;
            }
          }
          if (terminal.has(job.status)) {
            break;
          }
          await sleepWithAbort(POLL_DELAYS_MS[idleStep], streamAbort.signal);
        }
      } finally {
        request.signal.removeEventListener("abort", onRequestAbort);
        if (!streamAbort.signal.aborted) {
          send("data: [DONE]\n\n");
        }
        try {
          controller.close();
        } catch {
          // Flux déjà fermé côté client.
        }
      }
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
