import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import { buildDeepResearchStreamSignature } from "@/lib/research/live-activity";
import { getDeepResearchJobDTO } from "@/lib/research/store";

export const maxDuration = 60;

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

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastSignature = "";
      try {
        while (!request.signal.aborted && Date.now() - startedAt < 45_000) {
          const job = await getDeepResearchJobDTO({
            jobId: id,
            userId: session.userId,
          });
          if (!job) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ error: "not_found" })}\n\n`
              )
            );
            break;
          }
          const signature = buildDeepResearchStreamSignature(job);
          if (signature !== lastSignature) {
            lastSignature = signature;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ job })}\n\n`)
            );
          }
          if (terminal.has(job.status)) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      } finally {
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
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
