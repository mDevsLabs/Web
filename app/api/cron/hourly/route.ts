import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import {
  CRON_TICKS,
  type CronTickOutcome,
  runCronTick,
} from "@/lib/cron/ticks";
import { syncExternalMaintenanceToStore } from "@/lib/maintenance/maintenance-service";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 300;

/**
 * Orchestrateur CRON horaire unifié (`/api/cron/hourly`).
 *
 * Exécute TOUS les ticks (`agent`, `planning`, `may`, `notifications`,
 * `quizzly`, `vibe`, `mai-search-alerts`) EN PARALLÈLE dans une seule requête
 * afin de ne réveiller la base Neon qu'une seule fois par heure
 * (720 réveils/mois × 5 min × 0,25 CU ≈ 15 CU-hours/mois).
 */
async function handleHourlyCron(request: Request) {
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    if (decision.reason === "missing_secret") {
      console.error(
        "[cron/hourly] CRON_SECRET manquant dans un environnement déployé — refusé"
      );
    }
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const startedAt = Date.now();
  const [settled] = await Promise.all([
    Promise.allSettled(CRON_TICKS.map((definition) => runCronTick(definition))),
    // Synchronise l'état de maintenance externe hors du chemin chaud de `proxy.ts`.
    syncExternalMaintenanceToStore().catch((error) => {
      console.warn(
        "[cron/hourly] Synchronisation maintenance externe ignorée :",
        error instanceof Error ? error.message : String(error)
      );
    }),
  ]);

  const outcomes: CronTickOutcome[] = settled.map((result, index) => {
    const name = CRON_TICKS[index]!.name;
    if (result.status === "fulfilled") {
      return result.value;
    }
    return {
      durationMs: Date.now() - startedAt,
      error:
        result.reason instanceof Error
          ? result.reason.message.slice(0, 300)
          : "inconnu",
      name,
      ok: false,
      status: 500,
    };
  });

  const failed = outcomes.filter((o) => !o.ok);
  const ok = failed.length === 0;

  return NextResponse.json(
    {
      durationMs: Date.now() - startedAt,
      failedCount: failed.length,
      ok,
      outcomes,
      timestamp: new Date().toISOString(),
      total: outcomes.length,
    },
    { status: ok ? 200 : 207 }
  );
}

export async function GET(request: Request) {
  return handleHourlyCron(request);
}

export async function POST(request: Request) {
  return handleHourlyCron(request);
}
