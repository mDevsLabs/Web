import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { runPlanningTick } from "@/lib/planning/executor";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 300;

async function isAuthorized(request: Request): Promise<boolean> {
  // Secret uniquement via header (jamais en query : logs/proxy/history).
  // Vérification synchrone avant tout accès base ou session.
  // Fail-closed dans tout environnement déployé : voir
  // `lib/security/cron-auth.ts`.
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    if (decision.reason === "missing_secret") {
      console.error(
        "[cron/planning] CRON_SECRET manquant dans un environnement déployé — refusé"
      );
    }
    return false;
  }
  return true;
}

async function handleCronExecution(request: Request) {
  const authorized = await isAuthorized(request);

  if (!authorized) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }

  const report = await runPlanningTick();
  return NextResponse.json(report);
}

export async function GET(request: Request) {
  return handleCronExecution(request);
}

export async function POST(request: Request) {
  return handleCronExecution(request);
}
