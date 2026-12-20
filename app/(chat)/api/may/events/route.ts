export const maxDuration = 15;

/**
 * GET /api/may/events — Ancien flux SSE permanent désactivé pour réduire la
 * consommation Fluid Compute Vercel (et éviter une connexion Redis dupliquée
 * par onglet ouvert). La synchronisation utilise désormais un polling adaptatif
 * côté client (`hooks/use-may-sync.ts`).
 */
export async function GET() {
  return Response.json(
    {
      code: "deprecated",
      message:
        "Le flux SSE permanent est désactivé. Utilisez le polling adaptatif sur /api/may/thread.",
    },
    {
      headers: { "Cache-Control": "no-store" },
      status: 410,
    }
  );
}
