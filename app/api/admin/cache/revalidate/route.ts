import { revalidateTag } from "next/cache";
import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import { errorResponse } from "@/lib/api/error-response";
import { isResolvedAdminUser } from "@/lib/auth/admin-policy.server";
import { getMaiUserStrict } from "@/lib/auth/session";
import { verifyCronAuth } from "@/lib/security/timing";

/**
 * Route d'invalidation ciblée du cache Next (`revalidateTag`) après mise à jour
 * d'un catalogue public (ex. `scripts/updateModels.ts` ou action admin).
 *
 * Sécurité :
 *  - soit en-tête `Authorization: Bearer ${CRON_SECRET}` (vérification synchrone avant DB) ;
 *  - soit session administrateur vérifiée en mode strict (`getMaiUserStrict`).
 */

const ALLOWED_CACHE_TAGS = ["models", "changelog", "plugins"] as const;

const revalidateBodySchema = z.object({
  tags: z.array(z.enum(ALLOWED_CACHE_TAGS)).min(1).max(10).optional(),
});

async function isAuthorized(request: Request): Promise<boolean> {
  // 1. Secret CRON / automatisation vérifié sans réveiller Postgres.
  if (process.env.CRON_SECRET && verifyCronAuth(request)) {
    return true;
  }

  // 2. Fallback admin humain authentifié en mode strict. Décision unique
  // (rôle `admin` en base ou allowlist fail-closed), comme le support.
  const user = await getMaiUserStrict();
  if (!user) return false;
  // Même identité canonique que `requireUser` : l'ID, à défaut l'adresse.
  const userId = user.id || user.email;
  return isResolvedAdminUser({ email: user.email, userId });
}

export async function POST(request: Request) {
  if (!(await isAuthorized(request))) {
    return errorResponse("auth_required", {
      message: "Authentification requise.",
      status: 401,
    });
  }

  let parsedBody: z.infer<typeof revalidateBodySchema> = {};
  try {
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.SIMPLE_ACTION,
      {
        fallbackOnInvalidJson: {},
      }
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const raw = bodyResult.data as unknown;
    const result = revalidateBodySchema.safeParse(raw);
    if (!result.success) {
      return errorResponse("invalid_request", {
        message: "Étiquettes de cache invalides (models, changelog, plugins).",
      });
    }
    parsedBody = result.data;
  } catch {
    return errorResponse("invalid_request", {
      message: "Corps JSON invalide.",
    });
  }

  const tags = parsedBody.tags ?? ["models"];
  for (const tag of tags) {
    revalidateTag(tag, { expire: 0 });
  }

  return Response.json({
    ok: true,
    revalidatedAt: new Date().toISOString(),
    tags,
  });
}
