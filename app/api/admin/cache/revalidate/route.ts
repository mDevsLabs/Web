import { revalidateTag } from "next/cache";
import { z } from "zod";
import { errorResponse } from "@/lib/api/error-response";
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

function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const raw = process.env.MAI_ADMIN_EMAILS || process.env.ADMIN_EMAILS || "";
  const admins = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return admins.includes(email.trim().toLowerCase());
}

async function isAuthorized(request: Request): Promise<boolean> {
  // 1. Secret CRON / automatisation vérifié sans réveiller Postgres.
  if (process.env.CRON_SECRET && verifyCronAuth(request)) {
    return true;
  }

  // 2. Fallback admin humain authentifié en mode strict.
  const user = await getMaiUserStrict();
  return Boolean(user && isAdminEmail(user.email));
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
    const raw = (await request.json().catch(() => ({}))) as unknown;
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
