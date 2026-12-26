import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { cloreLiguesEchues } from "@/lib/quizzly/league-store";
import {
  planifierClotureLigueQuizzly,
  traiterRappelQuotidienCron,
} from "@/lib/quizzly/notifications";
import { authorizeCronRequestAsync } from "@/lib/security/cron-auth";

export const maxDuration = 60;

async function isAuthorized(request: Request): Promise<boolean> {
  // Fail-closed dans tout environnement déployé (voir
  // `lib/security/cron-auth.ts`).
  const decision = await authorizeCronRequestAsync(request);
  if (!decision.ok) {
    if (decision.reason === "missing_secret") {
      console.error(
        "[cron/quizzly] CRON_SECRET manquant dans un environnement déployé — refusé"
      );
    }
    return false;
  }
  return true;
}

export async function POST(request: Request) {
  if (!(await isAuthorized(request))) {
    return errorResponse("auth_required", { message: "Non autorisé." });
  }
  try {
    const bodyResult = await readBoundedJsonBody<{
      action?: string;
      targetDay?: string;
      userId?: string;
    } | null>(request, BODY_LIMITS.STANDARD_CRUD, {
      fallbackOnInvalidJson: null,
    });
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.data;

    if (
      body?.action === "daily_reminder" &&
      typeof body.userId === "string" &&
      typeof body.targetDay === "string"
    ) {
      const outcome = await traiterRappelQuotidienCron({
        targetDay: body.targetDay,
        userId: body.userId,
      });
      return Response.json({ ok: true, reminderSent: outcome.sent });
    }

    const closed = await cloreLiguesEchues();
    await planifierClotureLigueQuizzly();
    return Response.json({ closed, ok: true });
  } catch (error) {
    console.error("POST /api/cron/quizzly", error);
    return errorResponse("database_error");
  }
}
