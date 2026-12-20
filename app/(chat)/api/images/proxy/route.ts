import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse, logError } from "@/lib/api/error-response";
import { enforceApiRateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/require-user";
import { getMaiSessionToken } from "@/lib/auth/session";
import { isProviderImageUrl } from "@/lib/images/display-src";
import { sniffImageType } from "@/lib/search/image-sniff";
import { safeFetchBuffer } from "@/lib/web/safe-fetch";

/**
 * GET /api/images/proxy?src=… — sert une image générée depuis le CDN du
 * fournisseur, sur notre propre origine.
 *
 * POURQUOI : l'URL renvoyée par FLUX (`result.sample`) pointe sur un hôte
 * absent de l'`img-src` de la CSP. L'`<img>` était bloquée et l'utilisateur
 * devait télécharger l'image pour la voir. Servir l'octet par notre origine
 * corrige l'affichage sans élargir la CSP à un tiers.
 *
 * GARDE-FOUS (le proxy n'est pas un relais ouvert) :
 *  - session obligatoire ;
 *  - HTTPS uniquement, et hôte dans la liste `PROVIDER_IMAGE_HOSTS` ;
 *  - lecture par `safeFetchBuffer` : DNS épinglé, redirections revalidées,
 *    corps plafonné, type MIME contrôlé ;
 *  - aucune URL signée journalisée (seul l'hôte l'est).
 */

const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 15_000;
const IMAGE_CACHE_SECONDS = 86_400;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
];

const srcSchema = z.string().trim().min(1).max(2048);

export async function GET(req: NextRequest) {
  const token = await getMaiSessionToken();
  const auth = await requireUser(token ?? undefined);
  if (!auth) {
    return errorResponse("auth_required", {
      message: "Connectez-vous pour afficher cette image.",
    });
  }

  const limited = await enforceApiRateLimit({
    action: "image_proxy",
    request: req,
    userId: auth.userId,
  });
  if (limited) {
    return limited;
  }

  const parsed = srcSchema.safeParse(req.nextUrl.searchParams.get("src"));
  if (!parsed.success) {
    return errorResponse("invalid_request", {
      message: "Source d'image manquante ou invalide.",
    });
  }

  const source = parsed.data;
  if (!isProviderImageUrl(source)) {
    // Ne pas révéler la liste : le message reste générique.
    return errorResponse("invalid_request", {
      message: "Cette source d'image n'est pas autorisée.",
      status: 403,
    });
  }

  const result = await safeFetchBuffer(source, {
    allowedContentTypes: ALLOWED_IMAGE_TYPES,
    maxBytes: IMAGE_MAX_BYTES,
    timeoutMs: IMAGE_TIMEOUT_MS,
  });

  if (!result.ok) {
    // L'URL porte une signature : on ne journalise que son hôte et le statut.
    let host = "inconnu";
    try {
      host = new URL(source).hostname;
    } catch {
      // URL déjà validée plus haut ; on garde le libellé neutre.
    }
    logError("Proxy image : échec de lecture amont", {
      error: result.error,
      host,
      status: result.status,
    });
    return errorResponse("upstream_error", {
      message: "L'image n'a pas pu être récupérée.",
      status: 502,
    });
  }

  const detected = sniffImageType(result.buffer);
  if (!detected) {
    return errorResponse("invalid_request", {
      message: "Format d'image non autorisé.",
      status: 415,
    });
  }

  return new NextResponse(new Uint8Array(result.buffer), {
    headers: {
      "Cache-Control": `private, max-age=${IMAGE_CACHE_SECONDS}, immutable`,
      "Content-Length": String(result.bytes),
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Type": detected,
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
    },
    status: 200,
  });
}
