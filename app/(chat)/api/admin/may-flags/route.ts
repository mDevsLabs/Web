import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { requireUser, unauthorizedResponse } from "@/lib/auth/require-user";
import {
  deleteMayFeatureFlag,
  listMayFeatureFlags,
  upsertMayFeatureFlag,
} from "@/lib/may/feature-flag";
import { refuserMutationCrossOrigin } from "@/lib/security/origine-confiance";

/**
 * Administration des feature flags May (dogfooding par compte puis ouverture
 * par forfait Plus / Pro / Max).
 *
 * Confidentialité stricte : aucune donnée ni aucun contenu de fil May n'est
 * jamais consultable via les routes d'administration.
 */

const upsertSchema = z.object({
  enabled: z.boolean(),
  note: z.string().max(300).nullable().optional(),
  scope: z.enum(["global", "tier", "user"]),
  targetKey: z.string().trim().min(1).max(200),
});

const deleteSchema = z.object({
  scope: z.enum(["global", "tier", "user"]),
  targetKey: z.string().trim().min(1).max(200),
});

function validateTarget(
  scope: "global" | "tier" | "user",
  targetKey: string
): string | null {
  const clean = targetKey.trim().toLowerCase();
  if (scope === "global" && clean !== "may") {
    return "Pour la portée globale, targetKey doit valoir « may ».";
  }
  if (scope === "tier" && !["plus", "pro", "max"].includes(clean)) {
    return "May ne peut être activée que sur les forfaits plus, pro ou max (jamais free).";
  }
  return null;
}

async function requireAdminSession() {
  const session = await requireUser();
  if (!session) {
    return { response: unauthorizedResponse(), session: null };
  }
  if (
    !(await isResolvedAdminUser({
      email: session.user.email,
      userId: session.userId,
    }))
  ) {
    return {
      response: errorResponse("access_denied", {
        message: "Droits administrateur requis.",
        status: 403,
      }),
      session: null,
    };
  }
  return { response: null, session };
}

export async function GET() {
  const { response } = await requireAdminSession();
  if (response) {
    return response;
  }

  try {
    const flags = await listMayFeatureFlags();
    return Response.json({
      envSummary: {
        hasAllowedEmails: Boolean(process.env.MAY_ALLOWED_EMAILS?.trim()),
        hasAllowedUserIds: Boolean(process.env.MAY_ALLOWED_USER_IDS?.trim()),
        mayEnabledEnv: process.env.MAY_ENABLED ?? "default",
        publicTiersEnv: process.env.MAY_PUBLIC_TIERS ?? "",
      },
      flags,
    });
  } catch (error) {
    logError("GET /api/admin/may-flags", error);
    return errorResponse("internal_error", {
      message: "Impossible de charger les flags May.",
    });
  }
}

export async function PUT(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const { response, session } = await requireAdminSession();
  if (response || !session) {
    return response;
  }

  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsed = upsertSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const targetError = validateTarget(
      parsed.data.scope,
      parsed.data.targetKey
    );
    if (targetError) {
      return errorResponse("invalid_request", { message: targetError });
    }
    const flag = await upsertMayFeatureFlag({
      enabled: parsed.data.enabled,
      note: parsed.data.note ?? null,
      scope: parsed.data.scope,
      targetKey: parsed.data.targetKey,
      updatedBy: session.userId,
    });
    return Response.json({ flag });
  } catch (error) {
    logError("PUT /api/admin/may-flags", error);
    return errorResponse("internal_error", {
      message: "Impossible d'enregistrer le flag May.",
    });
  }
}

export async function DELETE(request: Request) {
  const crossOrigin = refuserMutationCrossOrigin(request);
  if (crossOrigin) {
    return crossOrigin;
  }
  const { response } = await requireAdminSession();
  if (response) {
    return response;
  }

  try {
    const bodyResult2 = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION
    );
    if (!bodyResult2.ok) {
      return bodyResult2.response;
    }
    const parsed = deleteSchema.safeParse(bodyResult2.data);
    if (!parsed.success) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(parsed.error),
      });
    }
    const deleted = await deleteMayFeatureFlag(parsed.data);
    return Response.json({ deleted });
  } catch (error) {
    logError("DELETE /api/admin/may-flags", error);
    return errorResponse("internal_error", {
      message: "Impossible de supprimer le flag May.",
    });
  }
}
