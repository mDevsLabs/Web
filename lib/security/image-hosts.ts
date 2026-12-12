/**
 * SOURCE UNIQUE DES HÔTES D'IMAGES DISTANTES.
 *
 * Deux listes décrivaient les mêmes hôtes : la directive `img-src` de la CSP
 * (`lib/security/csp.ts`) et `images.remotePatterns` (`next.config.ts`). Elles
 * avaient divergé — `upload.fs.fr`, `i.ytimg.com` et l'origine de l'API étaient
 * acceptés par le navigateur mais refusés par l'optimiseur, et l'inverse était
 * vrai pour un hôte retiré d'un seul côté. Une image autorisée par la CSP mais
 * refusée par `next/image` ne s'affiche pas, sans erreur explicite.
 *
 * Les deux consommateurs construisent donc leur liste ICI. Le module n'a aucune
 * dépendance : il est lisible par `next.config.ts`, par la CSP et par les tests.
 *
 * `pathname` n'est jamais omis : Next.js remplace une omission par `**`, ce qui
 * autorise tout chemin sur l'hôte entier. Il n'est étendu à `/**` que là où le
 * chemin est réellement opaque (identifiant d'objet, préfixe de bucket en
 * sous-domaine).
 */

/** Hôtes de stockage d'objets : le bucket est un segment ou un sous-domaine. */
export const STORAGE_HOSTS = ["s3.z1storage.com", "*.r2.dev"] as const;

export type ImageRemotePattern = {
  hostname: string;
  pathname: string;
  protocol: "http" | "https";
};

/**
 * Motifs statiques, tous en HTTPS.
 *
 * Les préfixes suivent les URL que le code produit réellement :
 *   • `models.dev`      → `/logos/<laboratoire>.svg`
 *   • `favicon.im`      → `/<domaine>` (voir `lib/search/favicon.ts`)
 *   • `picsum.photos`   → `/seed/<graine>/<largeur>/<hauteur>`
 *   • `api.dicebear.com`→ `/7.x/<style>/svg`
 *   • `upload.fs.fr`    → `/<fichier>` (visuels du Site)
 *   • `i.ytimg.com`     → `/vi/<identifiant>/<miniature>.jpg`
 */
const STATIC_PATTERNS: ImageRemotePattern[] = [
  { hostname: "avatar.vercel.sh", pathname: "/*", protocol: "https" },
  {
    hostname: "*.public.blob.vercel-storage.com",
    // L'identifiant de blob est le chemin : il n'a pas de préfixe stable.
    pathname: "/**",
    protocol: "https",
  },
  { hostname: "models.dev", pathname: "/logos/*", protocol: "https" },
  { hostname: "api.dicebear.com", pathname: "/7.x/**", protocol: "https" },
  { hostname: "picsum.photos", pathname: "/seed/**", protocol: "https" },
  { hostname: "favicon.im", pathname: "/*", protocol: "https" },
  { hostname: "upload.fs.fr", pathname: "/*", protocol: "https" },
  { hostname: "i.ytimg.com", pathname: "/vi/**", protocol: "https" },
  // `s3.z1storage.com/<bucket>/<chemin>` : le premier segment est le bucket,
  // jamais un fichier à la racine de l'hôte.
  { hostname: "s3.z1storage.com", pathname: "/*/**", protocol: "https" },
  // `*.r2.dev/<chemin>` : le bucket est le SOUS-DOMAINE, le chemin est libre.
  { hostname: "*.r2.dev", pathname: "/**", protocol: "https" },
];

/** Hôtes dont le chemin est intrinsèquement opaque (aucun préfixe stable). */
export const UNBOUNDED_PATH_HOSTS = new Set([
  "*.public.blob.vercel-storage.com",
  "*.r2.dev",
]);

function normalizeOrigin(
  value: string | null | undefined
): { hostname: string; protocol: "http" | "https" } | null {
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return {
      hostname: url.hostname.toLowerCase(),
      protocol: url.protocol === "http:" ? "http" : "https",
    };
  } catch {
    return null;
  }
}

/**
 * Motifs complets : les statiques, puis l'origine de l'API mAI.
 *
 * L'API sert des pièces jointes et des images générées (`img-src` la déclare
 * déjà). L'ajouter ici aligne les deux politiques ; son chemin est opaque, donc
 * `/**` — une origine de confiance, pas un CDN tiers.
 */
export function buildImageRemotePatterns(
  maiApiOrigin: string | null | undefined = process.env
    .NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
): ImageRemotePattern[] {
  const patterns = [...STATIC_PATTERNS];
  const origin = normalizeOrigin(maiApiOrigin);
  if (origin && !patterns.some((entry) => entry.hostname === origin.hostname)) {
    patterns.push({
      hostname: origin.hostname,
      pathname: "/**",
      protocol: origin.protocol,
    });
  }
  return patterns;
}

/**
 * Un hôte est autorisé s'il correspond à un motif de la CSP (le service
 * d'icônes, les vignettes YouTube, le stockage d'objets, l'API mAI, …).
 * Les motifs `*.domaine` couvrent les sous-domaines, pas le domaine nu.
 */
export function isAllowedImageHost(
  hostname: string,
  maiApiOrigin?: string | null
): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) {
    return false;
  }
  return buildImageRemotePatterns(maiApiOrigin).some((pattern) => {
    if (pattern.hostname.startsWith("*.")) {
      return host.endsWith(pattern.hostname.slice(1));
    }
    return host === pattern.hostname;
  });
}

/** Sources `img-src` correspondantes, dans l'ordre des motifs. */
export function imageCspSources(
  maiApiOrigin: string | null | undefined = process.env
    .NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
): string[] {
  return buildImageRemotePatterns(maiApiOrigin).map(
    (pattern) => `${pattern.protocol}://${pattern.hostname}`
  );
}
