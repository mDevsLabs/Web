import { randomBytes } from "node:crypto";
import { imageCspSources, STORAGE_HOSTS } from "./image-hosts";

/**
 * Politique de sécurité du contenu (CSP) de l'application, construite PAR
 * REQUÊTE : `proxy.ts` génère un nonce et l'injecte ici, Next.js le reprend
 * pour estampiller ses propres scripts (il lit le nonce dans l'en-tête CSP de
 * la requête).
 *
 * Trois règles :
 *
 *  1. Pas de `'unsafe-inline'` dans `script-src`. Un script inline sans le
 *     nonce de la requête ne s'exécute pas : c'est la protection réelle contre
 *     l'injection de balise `<script>`. `'unsafe-inline'` reste dans
 *     `style-src` (styles inline de Next et de Tailwind).
 *
 *  2. Aucun CDN tiers dans `script-src`. Les aperçus HTML (Tailwind, React,
 *     Babel) et Pyodide étaient chargés depuis `cdn.tailwindcss.com`,
 *     `unpkg.com` et `cdn.jsdelivr.net` : une compromission d'un paquet sur un
 *     CDN exécutait du code dans l'origine de l'application. Les aperçus sont
 *     désormais scripts par nonce (`'strict-dynamic'` n'est pas utilisé : les
 *     sources `'self'` doivent rester valides), et seule la distribution
 *     Pyodide garde une entrée, réduite à son CHEMIN — les autres paquets du
 *     même CDN restent interdits.
 *
 *  3. `'wasm-unsafe-eval'` reste requis : Pyodide charge son binaire Wasm.
 *     Ce mot-clé n'autorise pas `eval` sur du JavaScript.
 */

const PYODIDE_ORIGIN_PATH = "https://cdn.jsdelivr.net/pyodide/";

/**
 * Empreinte SHA-256 du script de chronométrage streaming injecté par React 19 /
 * Next.js 16 dans les coquilles pré-rendues (`cacheComponents: true`) :
 * `requestAnimationFrame(function(){$RT=performance.now()});`
 *
 * Les coquilles statiques pré-rendues ne reçoivent pas le nonce par requête
 * émis par `proxy.ts`. Autoriser uniquement cette empreinte exacte corrige le
 * blocage sans jamais réintroduire `'unsafe-inline'`.
 */
export const REACT_STREAMING_SHELL_TIMER_HASH =
  "'sha256-7mu4H06fwDCjmnxxr/xNHyuQC6pLTHr4M2E4jXw5WZs='";

/** Nonce cryptographique d'une requête (16 octets → base64). */
export function generateCspNonce(): string {
  return randomBytes(16).toString("base64");
}

const NONCE_PLACEHOLDER = "__MAI_CSP_NONCE__";
const cspTemplateCache = new Map<string, string>();

function buildCspTemplate(params: {
  allowCommunityAppFrames: boolean;
  includeNonce: boolean;
  isDev: boolean;
}): string {
  const cacheKey = `${params.allowCommunityAppFrames ? 1 : 0}:${params.isDev ? 1 : 0}:${params.includeNonce ? 1 : 0}`;
  const cached = cspTemplateCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  // Fichiers cloud et avatars servis directement depuis le stockage S3/R2.
  const storageHosts = STORAGE_HOSTS.map((host) => `https://${host}`);

  const scriptSrc = [
    "'self'",
    ...(params.includeNonce ? [`'nonce-${NONCE_PLACEHOLDER}'`] : []),
    REACT_STREAMING_SHELL_TIMER_HASH,
    // Pyodide charge son binaire WebAssembly. N'autorise QUE la compilation
    // Wasm, pas `eval` sur du JavaScript.
    "'wasm-unsafe-eval'",
    // Distribution Pyodide uniquement (worker Python). Le chemin restreint
    // évite d'ouvrir tout le CDN aux scripts de la page.
    PYODIDE_ORIGIN_PATH,
    ...(params.isDev ? ["'unsafe-eval'"] : []),
  ];

  const directives: Record<string, string[]> = {
    "base-uri": ["'self'"],
    "connect-src": [
      "'self'",
      // Pyodide télécharge ses paquets (index, wheel) depuis ce CDN.
      "https://cdn.jsdelivr.net",
      "https://kroki.io",
      ...(params.isDev ? ["ws:", "wss:", "http://localhost:*"] : []),
    ],
    "default-src": ["'self'"],
    "font-src": ["'self'", "data:"],
    "form-action": ["'self'"],
    // `'none'` et non `'self'` : l'application ne doit pas être intégrable dans
    // une iframe tierce. C'est la protection contre le clickjacking que
    // `X-Frame-Options` apporte, mais en moderne — et il est ajouté en doublon
    // plus bas pour les navigateurs anciens.
    "frame-ancestors": ["'none'"],
    // `data:` est volontairement ABSENT : une iframe `data:` est un document
    // construit par la page, exactement ce que `frame-src` doit borner. Les
    // aperçus HTML passent par `blob:` et par des cadres de même origine.
    "frame-src": [
      "'self'",
      "blob:",
      // Interfaces isolées des Applications de la communauté mAI Tools (uniquement
      // sur `/tools/**`, toujours HTTPS + `<iframe sandbox>` + consentement).
      ...(params.allowCommunityAppFrames ? ["https:"] : []),
      "https://*.public.blob.vercel-storage.com",
      // Les vidéos de présentation des modèles et la carte d'actualité mAI-2
      // sont des embeds YouTube : sans ces origines, l'iframe resterait blanche.
      "https://www.youtube.com",
      "https://www.youtube-nocookie.com",
      ...storageHosts,
    ],
    // Les hôtes d'images sont construits par `lib/security/image-hosts.ts`, la
    // MÊME source que `images.remotePatterns` de `next.config.ts`. Deux listes
    // tenues à la main avaient divergé : un hôte accepté par la CSP mais
    // refusé par l'optimiseur affiche une image cassée, sans erreur.
    "img-src": ["'self'", "data:", "blob:", ...imageCspSources()],
    "manifest-src": ["'self'"],
    "media-src": [
      "'self'",
      "data:",
      "blob:",
      "https://*.public.blob.vercel-storage.com",
      // Même hébergeur pour les éventuelles vidéos d'actualité en lecteur HTML5.
      "https://upload.fs.fr",
      ...storageHosts,
    ],
    "object-src": ["'none'"],
    // Doit être déclarée à part : `report-uri` est une directive propre, pas un
    // mot-clé acceptant une liste de sources.
    "report-uri": ["/api/security/csp-report"],
    "script-src": scriptSrc,
    "style-src": ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
    "worker-src": ["'self'", "blob:"],
  };

  const rendered = Object.entries(directives)
    .map(([directive, values]) => `${directive} ${values.join(" ")}`)
    .join("; ");
  cspTemplateCache.set(cacheKey, rendered);
  return rendered;
}

export function buildContentSecurityPolicy({
  allowCommunityAppFrames = false,
  nonce,
  isDev = process.env.NODE_ENV === "development",
}: {
  allowCommunityAppFrames?: boolean;
  nonce?: string;
  isDev?: boolean;
} = {}): string {
  const template = buildCspTemplate({
    allowCommunityAppFrames,
    includeNonce: Boolean(nonce),
    isDev,
  });
  return nonce ? template.replace(NONCE_PLACEHOLDER, nonce) : template;
}
