import "server-only";

import { type SafeFetchFailure, safeFetchBuffer } from "@/lib/web/safe-fetch";

// Récupération d'une image distante pour le changement de photo de profil.
// Garde SSRF stricte : HTTPS uniquement, aucune adresse privée/localhost/
// link-local/métadonnées cloud, redirections limitées et revalidées à chaque
// saut, taille plafonnée, timeout, types MIME réellement autorisés (sniff des
// magic bytes, pas de confiance dans l'extension ou le Content-Type seul).
// Aucun cookie, token ou header utilisateur n'est transmis au domaine distant.
//
// Le transport est `lib/web/safe-fetch.ts` : la résolution DNS est faite AVANT
// la connexion, toutes les adresses sont validées, puis l'adresse choisie est
// ÉPINGLÉE sur le socket (`lookup`). Le `fetch` natif ne pouvait pas offrir
// cette garantie : il relançait une résolution entre la validation et la
// connexion, ce qui laissait la fenêtre de DNS rebinding ouverte.

export const REMOTE_IMAGE_MAX_BYTES = 10 * 1024 * 1024; // aligné sur /upload-avatar (10 Mo)
export const REMOTE_IMAGE_TIMEOUT_MS = 8000;
export const REMOTE_IMAGE_MAX_REDIRECTS = 3;

export type RemoteImageError =
  | { code: "blocked_host"; message: string }
  | { code: "invalid_url"; message: string }
  | { code: "network"; message: string }
  | { code: "not_an_image"; message: string }
  | { code: "too_large"; message: string }
  | { code: "timeout"; message: string }
  | { code: "too_many_redirects"; message: string };

export type RemoteImage =
  | { ok: true; bytes: Uint8Array; contentType: string }
  | { ok: false; error: RemoteImageError };

export type ImageSourceValidation =
  | { ok: true; url: string }
  | { ok: false; error: RemoteImageError };

// La classification des adresses (IPv4 sous toutes ses formes, IPv6 mappées,
// NAT64) et le rejet des plages privées/réservées vivent dans
// `lib/web/ssrf.ts` : une seule implémentation pour tous les appels sortants.

// Types MIME réellement autorisés — le sniff des magic bytes reste l'arbitre.
const ALLOWED_MIME_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function isAllowedImageMime(mime: string): boolean {
  return ALLOWED_MIME_TYPES.has(mime.toLowerCase());
}

// Validation statique d'une URL d'image fournie par l'utilisateur.
export function parseRemoteImageUrl(rawUrl: string): ImageSourceValidation {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      error: { code: "invalid_url", message: "URL invalide." },
      ok: false,
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      error: {
        code: "invalid_url",
        message: "Seules les URL HTTPS sont acceptées.",
      },
      ok: false,
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    // Littéraux IP (v4 ou v6 entre crochets).
    /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) ||
    hostname.startsWith("[") ||
    // Credentials dans l'URL : jamais.
    parsed.username ||
    parsed.password
  ) {
    return {
      error: {
        code: "blocked_host",
        message: "Cette adresse est interdite.",
      },
      ok: false,
    };
  }

  if (!parsed.hostname.includes(".")) {
    return {
      error: {
        code: "blocked_host",
        message: "Nom d'hôte invalide.",
      },
      ok: false,
    };
  }

  return { ok: true, url: parsed.toString() };
}

// Arbitre de type réel : magic bytes, jamais l'extension ni le seul
// Content-Type déclaré. Exporté pour la relire des pièces jointes (route
// settings) — mêmes règles, une seule implémentation.
export function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) {
    return null;
  }
  // JPEG : FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG : 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  // GIF : GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return "image/gif";
  }
  // WebP : RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  // AVIF : ....ftypavif / ....ftypavis
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    (bytes[11] === 0x66 || bytes[11] === 0x73)
  ) {
    return "image/avif";
  }
  return null;
}

function errorFromStatus(status: number): RemoteImageError {
  if (status === 413) {
    return {
      code: "too_large",
      message: "Image distante trop volumineuse (max 10 Mo).",
    };
  }
  if (status === 404 || status === 410) {
    return {
      code: "network",
      message: "Image distante introuvable.",
    };
  }
  return {
    code: "network",
    message: `Le serveur distant a répondu ${status}.`,
  };
}

/**
 * Traduit un échec de `safeFetch` vers les codes d'erreur de l'interface. Le
 * détail (hôte, chemin, message réseau) n'est jamais renvoyé à l'appelant :
 * seule la catégorie l'est.
 */
function mapSafeFetchFailure(failure: SafeFetchFailure): RemoteImageError {
  const message = failure.error;
  if (failure.status === 413) {
    return {
      code: "too_large",
      message: "Image distante trop volumineuse (max 10 Mo).",
    };
  }
  if (/trop de redirections|redirection vers un protocole/i.test(message)) {
    return {
      code: /protocole/i.test(message) ? "invalid_url" : "too_many_redirects",
      message: "Trop de redirections (max 3).",
    };
  }
  if (/protocole/i.test(message)) {
    return { code: "invalid_url", message: "Redirection invalide." };
  }
  if (/interdite|adresse ip non autorisée|privée|locale/i.test(message)) {
    return {
      code: "blocked_host",
      message: "Cette adresse est interdite.",
    };
  }
  if (/délai|timeout/i.test(message)) {
    return {
      code: "timeout",
      message: "Délai dépassé lors de la récupération de l'image.",
    };
  }
  if (/type de contenu/i.test(message)) {
    return {
      code: "not_an_image",
      message:
        "Le contenu distant n'est pas une image autorisée (JPEG, PNG, WebP ou GIF).",
    };
  }
  if (failure.status !== undefined) {
    return errorFromStatus(failure.status);
  }
  return {
    code: "network",
    message: "Impossible de joindre le serveur distant.",
  };
}

export type RemoteImageFetchOptions = {
  /** Résolveur DNS injectable (tests). */
  resolver?: (hostname: string) => Promise<string[]>;
  /** Transport injectable (tests) ; par défaut le client DNS épinglé. */
  fetchBuffer?: typeof safeFetchBuffer;
};

export async function fetchRemoteImage(
  rawUrl: string,
  options: RemoteImageFetchOptions = {}
): Promise<RemoteImage> {
  const validated = parseRemoteImageUrl(rawUrl);
  if (!validated.ok) {
    return { error: validated.error, ok: false };
  }

  // `safeFetchBuffer` résout puis épingle l'adresse validée, suit les
  // redirections en `manual` avec revalidation complète à chaque saut et lit
  // le corps en flux avec plafond. HTTPS est exigé sur CHAQUE saut.
  const fetchBuffer = options.fetchBuffer ?? safeFetchBuffer;
  const result = await fetchBuffer(validated.url, {
    allowedProtocols: ["https:"],
    headers: { Accept: "image/jpeg,image/png,image/webp,image/gif" },
    maxBytes: REMOTE_IMAGE_MAX_BYTES,
    maxRedirects: REMOTE_IMAGE_MAX_REDIRECTS,
    resolver: options.resolver,
    timeoutMs: REMOTE_IMAGE_TIMEOUT_MS,
  });

  if (!result.ok) {
    return { error: mapSafeFetchFailure(result), ok: false };
  }

  if (result.truncated || result.bytes > REMOTE_IMAGE_MAX_BYTES) {
    return {
      error: {
        code: "too_large",
        message: "Image distante trop volumineuse (max 10 Mo).",
      },
      ok: false,
    };
  }

  const declaredType = (result.contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (declaredType && !isAllowedImageMime(declaredType)) {
    return {
      error: {
        code: "not_an_image",
        message:
          "Le contenu distant n'est pas une image autorisée (JPEG, PNG, WebP ou GIF).",
      },
      ok: false,
    };
  }

  const bytes = new Uint8Array(result.buffer);
  // Arbitre final : magic bytes réels, jamais l'extension ni le seul
  // Content-Type déclaré. SVG et tout contenu actif sont refusés ici.
  const sniffed = sniffImageMime(bytes);
  if (!sniffed) {
    return {
      error: {
        code: "not_an_image",
        message:
          "Le contenu distant n'est pas une image reconnue (SVG et contenus actifs refusés).",
      },
      ok: false,
    };
  }

  return { bytes, contentType: sniffed, ok: true };
}
