import { z } from "zod";
import { estJson, readBoundedBody } from "@/lib/api/bounded-body";
import { errorResponse, zodIssuesMessage } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import {
  ensureBlacklineSettingsRow,
  getBlacklineSettings,
  saveBlacklineSettings,
} from "@/lib/blackline/queries";
import {
  BLACKLINE_SETTINGS_BODY_MAX_BYTES,
  BLACKLINE_SETTINGS_MAX_BYTES,
  isValidBlacklineSettingsBody,
} from "@/lib/blackline/settings";
import { getClientIp } from "@/lib/net/client-ip";
import { lireNomAffiche } from "@/lib/quizzly/display-name";
import { superposerIndicatif } from "@/lib/quizzly/name";
import { checkApiRateLimit } from "@/lib/ratelimit";
import { origineConfiance } from "@/lib/security/origine-confiance";

/**
 * GET    /api/blackline/settings — les réglages enregistrés du compte.
 * PUT    /api/blackline/settings — remplace les réglages du compte.
 *
 * LE JEU EST OUVERT À TOUS LES FORFAITS
 *
 * Blackline ne consomme aucun token IA et ne fait appel à aucun service
 * payant : il n'y a donc pas de paywall, contrairement au mode
 * Agent. Un compte Free accède à ses réglages comme aux autres.
 *
 * LA MUTATION EST PROTÉGÉE PAR L'ORIGINE
 *
 * L'écriture utilise le cookie de session : une requête cross-site pourrait
 * y écrire des réglages sans que l'utilisateur l'ait demandé. La règle est
 * la même que celle de Vibe (`sec-fetch-site` puis comparaison d'origine).
 *
 * LE SERVEUR FAIT FOI
 *
 * L'objet reçu est normalisé avant écriture (voir lib/blackline/settings.ts) :
 * les clés illisibles sont ignorées, les nombres bornés, les énumérations
 * ramenées à une valeur connue. Un réglage illisible ne fait donc JAMAIS
 * échouer l'enregistrement des autres.
 */

const schema = z
  .object({
    settings: z.record(z.string(), z.unknown()),
  })
  .strict();

export async function GET() {
  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }
  try {
    const settings = await getBlacklineSettings(session.userId);
    const nom = await lireNomAffiche(session.user);
    return Response.json(
      {
        avatarUrl: nom.avatarUrl,
        displayName: nom.displayName,
        settings: {
          ...superposerIndicatif(settings, nom.displayName),
          ...(nom.avatarUrl ? { avatarUrl: nom.avatarUrl } : {}),
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/blackline/settings", error);
    return errorResponse("database_error");
  }
}

export async function PUT(request: Request) {
  if (!origineConfiance(request)) {
    return errorResponse("access_denied", {
      message: "Origine de la requête non autorisée.",
    });
  }

  const session = await requireUser();
  if (!session) {
    return errorResponse("auth_required");
  }

  // Rate-limit des mutations par compte + IP (anti-spam / DoS).
  const rate = await checkApiRateLimit({
    action: "blackline_settings",
    userId: session.userId,
    // Jamais la première entrée de XFF : elle est contrôlée par le client et
    // permettrait de changer de seau de rate-limit à chaque requête.
    ip: getClientIp(request.headers),
  });
  if (!rate.allowed) {
    return errorResponse("rate_limited", {
      message: "Trop de requêtes. Réessayez plus tard.",
      headers: { "Retry-After": String(rate.retryAfterSeconds) },
    });
  }

  // `Content-Type` JSON requis ; corps brut borné en OCTETS avant tout parsing.
  if (!estJson(request)) {
    return errorResponse("invalid_request", {
      message: "Content-Type application/json requis.",
    });
  }
  const brut = await readBoundedBody(
    request,
    BLACKLINE_SETTINGS_BODY_MAX_BYTES
  );
  if (!brut.ok) {
    return errorResponse("payload_too_large", {
      message: `Corps de la requête trop volumineux (max ${BLACKLINE_SETTINGS_BODY_MAX_BYTES} octets).`,
    });
  }
  let body: unknown = null;
  try {
    body = brut.text ? JSON.parse(brut.text) : null;
  } catch {
    body = null;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: zodIssuesMessage(parsed.error),
    });
  }

  // La taille est bornée AVANT l'écriture : une clé de plusieurs mégaoctets
  // ne doit jamais atteindre la base.
  if (!isValidBlacklineSettingsBody(parsed.data.settings)) {
    return errorResponse("payload_too_large", {
      message: `Les réglages Blackline dépassent la taille maximale (${BLACKLINE_SETTINGS_MAX_BYTES} octets).`,
    });
  }

  try {
    const nom = await lireNomAffiche(session.user);
    await ensureBlacklineSettingsRow(session.userId);
    const settings = await saveBlacklineSettings(
      session.userId,
      superposerIndicatif(parsed.data.settings, nom.displayName)
    );
    return Response.json(
      {
        avatarUrl: nom.avatarUrl,
        displayName: nom.displayName,
        settings: {
          ...superposerIndicatif(settings, nom.displayName),
          ...(nom.avatarUrl ? { avatarUrl: nom.avatarUrl } : {}),
        },
        success: true,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("PUT /api/blackline/settings", error);
    return errorResponse("database_error");
  }
}
