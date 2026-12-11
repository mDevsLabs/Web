/**
 * Politique d'URL des médias Vibe — module PUR, partagé client/serveur.
 *
 * POURQUOI CE MODULE
 *
 * `media_assets.url` était rendu tel quel dans `<img src>` et `<video src>`.
 * Un auteur pouvait donc y placer une URL externe et collecter l'IP et le
 * `Referer` de chaque lecteur, ou une URI `data:image/svg+xml` (SVG actif).
 * La règle est volontairement unique : l'écriture et le rendu l'appliquent
 * tous les deux, sinon une valeur ancienne ou injectée hors API passerait.
 *
 * Les hôtes autorisés sont le stockage objet (S3/R2) et le CDN configurés.
 * Côté navigateur, la liste est exposée par `NEXT_PUBLIC_VIBE_MEDIA_HOSTS`
 * (posée dans `next.config.ts`) : le client ne peut pas lire les secrets S3.
 */

export const VIBE_MEDIA_MAX_URL_LENGTH = 2048;

/** Hôtes acceptés même sans configuration explicite (stockage par défaut). */
export const VIBE_MEDIA_DEFAULT_HOSTS = [
  "s3.z1storage.com",
  "*.r2.dev",
] as const;

/** Extensions de média raster/vidéo autorisées. Le SVG est toujours refusé. */
const ALLOWED_MEDIA_EXTENSIONS = new Set([
  "avif",
  "bmp",
  "gif",
  "jpeg",
  "jpg",
  "m4v",
  "mov",
  "mp4",
  "ogg",
  "png",
  "tiff",
  "webm",
  "webp",
]);

// Caractères de contrôle et espaces : `new URL` accepte des formes qui ne
// devraient jamais atteindre un attribut `src`.
const UNSAFE_CHARS = /[\u0000-\u0020\u007f]/;

function normalizeHostEntry(entry: string): string | null {
  const value = entry.trim().toLowerCase();
  if (!value) {
    return null;
  }
  // Une valeur d'environnement peut être une URL complète : on ne garde que
  // l'hôte, jamais le schéma ni le chemin.
  if (value.includes("://")) {
    try {
      return new URL(value).hostname.toLowerCase() || null;
    } catch {
      return null;
    }
  }
  return value.replace(/\/.*$/, "");
}

/**
 * Fusionne la liste exposée au client avec les valeurs par défaut.
 * Une entrée illisible est ignorée : la règle se resserre, jamais ne s'ouvre.
 */
export function resolveVibeMediaHosts(
  raw?: string | null | undefined
): string[] {
  const hosts = new Set<string>(VIBE_MEDIA_DEFAULT_HOSTS);
  for (const entry of String(raw ?? "").split(",")) {
    const normalized = normalizeHostEntry(entry);
    if (normalized) {
      hosts.add(normalized);
    }
  }
  return [...hosts];
}

function hostMatches(hostname: string, pattern: string): boolean {
  const host = hostname.toLowerCase();
  const rule = pattern.toLowerCase();
  if (rule.startsWith("*.")) {
    const suffix = rule.slice(1); // ".r2.dev"
    return host.endsWith(suffix) && host.length > suffix.length;
  }
  return host === rule;
}

function hasAllowedExtension(pathname: string): boolean {
  const last = pathname.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  if (dot < 0 || dot === last.length - 1) {
    // Sans extension : le type est porté par `media_type`, on accepte (les
    // objets S3 peuvent être nommés par identifiant).
    return true;
  }
  return ALLOWED_MEDIA_EXTENSIONS.has(last.slice(dot + 1).toLowerCase());
}

/**
 * Vrai si l'URL peut être affichée dans Vibe.
 *
 * Accepte un chemin relatif à l'origine (`/uploads/...`) et une URL absolue
 * `https:` sur un hôte autorisé. Refuse : `javascript:`, `data:`, `blob:`,
 * `file:`, `http:` clair, les identifiants dans l'URL, les ports non standard,
 * les images SVG et les hôtes inconnus.
 */
export function isAllowedVibeMediaUrl(
  rawUrl: unknown,
  allowedHosts: readonly string[] = resolveVibeMediaHosts(
    process.env.NEXT_PUBLIC_VIBE_MEDIA_HOSTS
  )
): boolean {
  if (typeof rawUrl !== "string") {
    return false;
  }
  const value = rawUrl.trim();
  if (
    value.length === 0 ||
    value.length > VIBE_MEDIA_MAX_URL_LENGTH ||
    UNSAFE_CHARS.test(value)
  ) {
    return false;
  }

  // Chemin relatif à l'origine : jamais `//` (protocol-relative = hôte externe).
  if (value.startsWith("/")) {
    if (value.startsWith("//")) {
      return false;
    }
    const pathOnly = value.split(/[?#]/)[0] ?? "";
    return hasAllowedExtension(pathOnly);
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username || parsed.password || parsed.port) {
    return false;
  }
  if (!hasAllowedExtension(parsed.pathname)) {
    return false;
  }
  return allowedHosts.some((pattern) => hostMatches(parsed.hostname, pattern));
}

/**
 * Normalise une URL de média Vibe autorisée (`string` nettoyée, sinon `null`).
 */
export function sanitizeVibeMediaUrl(
  rawUrl: unknown,
  allowedHosts?: readonly string[]
): string | null {
  if (!isAllowedVibeMediaUrl(rawUrl, allowedHosts)) {
    return null;
  }
  return (rawUrl as string).trim();
}

/**
 * Vrai si l'URL peut être utilisée comme avatar Vibe dans `<img src>`.
 *
 * Accepte tout média Vibe autorisé ainsi que les avatars SVG DiceBear
 * générés pour le compte système `@mAI` (`https://api.dicebear.com/7.x/...`).
 * Refuse `data:`, `javascript:`, `http:`, tout domaine tiers et tout SVG
 * arbitraire sur le stockage.
 */
export function isAllowedVibeAvatarUrl(
  rawUrl: unknown,
  allowedHosts?: readonly string[]
): boolean {
  if (isAllowedVibeMediaUrl(rawUrl, allowedHosts)) {
    return true;
  }
  if (typeof rawUrl !== "string") {
    return false;
  }
  const value = rawUrl.trim();
  if (
    value.length === 0 ||
    value.length > VIBE_MEDIA_MAX_URL_LENGTH ||
    UNSAFE_CHARS.test(value)
  ) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    !parsed.username &&
    !parsed.password &&
    !parsed.port &&
    parsed.hostname.toLowerCase() === "api.dicebear.com" &&
    parsed.pathname.startsWith("/7.x/")
  );
}

/**
 * Normalise une URL d'avatar Vibe autorisée (`string` nettoyée, sinon `null`).
 */
export function sanitizeVibeAvatarUrl(
  rawUrl: unknown,
  allowedHosts?: readonly string[]
): string | null {
  if (!isAllowedVibeAvatarUrl(rawUrl, allowedHosts)) {
    return null;
  }
  return (rawUrl as string).trim();
}
