import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/error-response";
import { getDueScheduledMessages } from "@/lib/db/queries";
import { executeScheduledMessage } from "@/lib/planning/executor";
import { authorizeCronRequest } from "@/lib/security/cron-auth";

export const maxDuration = 300;

async function isAuthorized(request: Request): Promise<boolean> {
  // Secret uniquement via header (jamais en query : logs/proxy/history).
  // Vérification synchrone avant tout accès base ou session.
  // Fail-closed dans tout environnement déployé : voir
  // `lib/security/cron-auth.ts`.
  const decision = authorizeCronRequest(request);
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

  const dueItems = await getDueScheduledMessages();
  const results: Array<
    { id: string; status: string } & Record<string, unknown>
  > = [];
  let executedCount = 0;
  let deferredCount = 0;

  for (const item of dueItems) {
    try {
      const res = await executeScheduledMessage(item.id);
      results.push({ id: item.id, ...res });
      if (res.deferred) {
        deferredCount += 1;
      } else {
        executedCount += 1;
      }
    } catch (err: any) {
      results.push({
        error: err?.message || String(err),
        id: item.id,
        status: "failed",
      });
    }
  }

  // `executedCount` comptait auparavant les items différés : un quota épuisé
  // apparaissait comme une réussite. Les deux sont distingués ici.
  return NextResponse.json({
    deferredCount,
    executedCount,
    results,
    timestamp: new Date().toISOString(),
  });
}

export async function GET(request: Request) {
  return handleCronExecution(request);
}

export async function POST(request: Request) {
  return handleCronExecution(request);
}
