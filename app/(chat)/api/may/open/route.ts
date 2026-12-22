import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireMayAccess } from "@/lib/may/access";
import { handleMayDailyOpen } from "@/lib/may/briefing";

const openSchema = z.object({
  localDate: z.string().max(16).optional(),
  timezone: z.string().max(64).optional(),
});

/**
 * POST /api/may/open
 * Ouverture quotidienne de May : valide le fuseau côté serveur, réclame
 * atomiquement le briefing du jour (minuit local strict) et streame la
 * génération si elle n'a pas encore eu lieu aujourd'hui.
 */
export async function POST(request: Request) {
  const access = await requireMayAccess({ allowFrozenRead: false, request });
  if (!access.allowed) {
    return access.response;
  }

  try {
    const raw = await request.json().catch(() => ({}));
    const parsed = openSchema.safeParse(raw);
    const timezone = parsed.success ? parsed.data.timezone : undefined;

    return await handleMayDailyOpen({
      abortSignal: request.signal,
      clientTimezone: timezone,
      tier: access.context.tier,
      userId: access.context.userId,
    });
  } catch (error) {
    logError("POST /api/may/open", error);
    return errorResponse("internal_error", {
      message: "Impossible de préparer le briefing quotidien de May.",
    });
  }
}
