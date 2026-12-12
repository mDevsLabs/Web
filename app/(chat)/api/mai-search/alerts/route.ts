import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import {
  planGuardResponse,
  requireAuthenticatedTier,
} from "@/lib/auth/plan-guard";
import { isEventDrivenCronEnabled, planifierReveil } from "@/lib/cron/schedule";
import { getUserPreferences } from "@/lib/db/queries";
import {
  createUserSearchAlert,
  listUserSearchAlerts,
} from "@/lib/db/queries/search-alerts";
import {
  getTierSearchAlertLimit,
  getTierSearchResultsMax,
} from "@/lib/plans/tier-limits";
import {
  computeNextAlertRunAt,
  normalizeAlertLanguage,
  normalizeAlertTimeZone,
  resolveAlertSearchConfig,
} from "@/lib/search/alerts-logic";
import {
  isSearchableQuery,
  MAI_SEARCH_MAX_QUERY_LENGTH,
} from "@/lib/search/query";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

const createAlertSchema = z
  .object({
    count: z.number().int().min(1).max(200).optional(),
    frequency: z.enum(["daily", "weekly"]).default("daily"),
    lang: z.string().max(16).optional(),
    query: z.string().trim().min(2).max(MAI_SEARCH_MAX_QUERY_LENGTH),
    sources: z.array(z.string()).max(10).optional(),
    timezone: z.string().max(64).optional(),
  })
  .strict();

/**
 * CRUD des veilles mAI Search sauvegardées.
 * Le serveur impose toujours le plafond des préférences utilisateur et les
 * bornes du forfait (un forfait illisible retombe sur `free`).
 */
export async function GET() {
  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const tier = guard.tier;

  const alerts = await listUserSearchAlerts(userId);
  return NextResponse.json(
    {
      alerts,
      limits: {
        maxAlerts: getTierSearchAlertLimit(tier),
        maxResultsPerSource: getTierSearchResultsMax(tier),
      },
      qstashConfigured: isEventDrivenCronEnabled(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }

  const guard = await requireAuthenticatedTier();
  if (!guard.allowed) {
    return planGuardResponse(guard)!;
  }
  const userId = guard.user.id || guard.user.email;
  const tier = guard.tier;

  const bodyResult = await readBoundedBody(request, 8192);
  if (!bodyResult.ok) {
    return errorResponse("invalid_request", {
      message:
        bodyResult.reason === "too_large"
          ? "Requête trop volumineuse."
          : "Corps de requête illisible.",
      status: bodyResult.reason === "too_large" ? 413 : 400,
    });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return errorResponse("invalid_request", { message: "JSON invalide." });
  }

  const parsed = createAlertSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  if (!isSearchableQuery(parsed.data.query)) {
    return errorResponse("invalid_request", {
      message: "Requête trop courte ou non recherchable pour une veille.",
      status: 400,
    });
  }

  const existing = await listUserSearchAlerts(userId);
  const maxAlerts = getTierSearchAlertLimit(tier);
  if (existing.length >= maxAlerts) {
    return errorResponse("quota_exceeded", {
      message: `Vous avez atteint le plafond de ${maxAlerts} veilles pour votre forfait.`,
      status: 429,
    });
  }

  const prefs = await getUserPreferences(userId).catch(() => null);
  const resolved = resolveAlertSearchConfig({
    preferredCount: prefs?.searchResultCount ?? null,
    preferredSources: Array.isArray(prefs?.searchSources)
      ? prefs.searchSources
      : null,
    requestedCount: parsed.data.count ?? null,
    requestedSources: parsed.data.sources ?? null,
    tier,
  });

  const timezone = normalizeAlertTimeZone(parsed.data.timezone);
  const lang = normalizeAlertLanguage(
    parsed.data.lang ?? prefs?.searchLanguage
  );
  const nextRunAt = computeNextAlertRunAt({
    frequency: parsed.data.frequency,
    timezone,
  });

  const alert = await createUserSearchAlert({
    frequency: parsed.data.frequency,
    lang,
    nextRunAt,
    query: parsed.data.query,
    resultCount: resolved.count,
    sources: resolved.sources,
    timezone,
    userId,
  });

  const wake = await planifierReveil({
    deduplicationId: `mai-search-alert-${alert.id}-${nextRunAt.getTime()}`,
    echeance: nextRunAt,
    payload: { alertId: alert.id },
    route: "/api/cron/mai-search-alerts",
  });

  return NextResponse.json(
    {
      alert,
      scheduled: wake.scheduled,
      scheduleReason: wake.scheduled ? null : wake.reason,
    },
    { headers: { "Cache-Control": "no-store" }, status: 201 }
  );
}
