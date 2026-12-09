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
 *  3. `'wasm-unsafe-eval'` reste requis : Blackline compile le WebAssembly de
 *     sa physique (Rapier) et Pyodide charge son binaire Wasm. Ce mot-clé
 *     n'autorise pas `eval` sur du JavaScript.
 */

const PYODIDE_ORIGIN_PATH = "https://cdn.jsdelivr.net/pyodide/";

/** Nonce cryptographique d'une requête (16 octets → base64). */
export function generateCspNonce(): string {
  return randomBytes(16).toString("base64");
}

export function buildContentSecurityPolicy({
  nonce,
  isDev = process.env.NODE_ENV === "development",
}: {
  nonce?: string;
  isDev?: boolean;
} = {}): string {
  // Origine de l'API mAI, telle que configurée pour le backend. Elle doit être
  // déclarée explicitement dans connect-src : les navigateurs refusent de la
  // déduire, et une politique trop étroite coupe le réseau en silence (des
  // erreurs de console, pas une page d'explication).
  const apiOrigin = (() => {
    try {
      return new URL(
        process.env.NEXT_PUBLIC_MAI_API_URL || "https://mai.val.run"
      ).origin;
    } catch {
      return "https://mai.val.run";
    }
  })();

  // Fichiers cloud et avatars servis directement depuis le stockage S3/R2
  // (S3_PUBLIC_URL / S3_PUBLIC_URL_* côté backend Val Town).
  const storageHosts = STORAGE_HOSTS.map((host) => `https://${host}`);

  const scriptSrc = [
    "'self'",
    ...(nonce ? [`'nonce-${nonce}'`] : []),
    // Blackline compile le WebAssembly de sa physique (Rapier), Pyodide son
    // binaire Wasm. N'autorise QUE la compilation Wasm, pas `eval` sur du
    // JavaScript.
    "'wasm-unsafe-eval'",
    // Distribution Pyodide uniquement (worker Python). Le chemin restreint
    // évite d'ouvrir tout le CDN aux scripts de la page.
    PYODIDE_ORIGIN_PATH,
    ...(isDev ? ["'unsafe-eval'"] : []),
  ];

  const directives: Record<string, string[]> = {
    "base-uri": ["'self'"],
    "connect-src": [
      "'self'",
      // Pyodide télécharge ses paquets (index, wheel) depuis ce CDN.
      "https://cdn.jsdelivr.net",
      "https://kroki.io",
      // Le relais BFF de Vibe (`app/(chat)/api/vibe/**`) porte désormais le
      // trafic Vibe : le fil, les messages et le temps réel de `/vibe` passent
      // par `'self'`, déjà présent ci-dessus. L'origine de l'API mAI reste
      // déclarée pour les appels qui lui échappent encore — l'authentification
      // Vibe et la révocation de session (cf. docs/2-vibe/INTEGRATION.md § 7).
      apiOrigin,
      ...(isDev ? ["ws:", "wss:", "http://localhost:*"] : []),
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
    "img-src": ["'self'", "data:", "blob:", ...imageCspSources(apiOrigin)],
    "manifest-src": ["'self'"],
    "media-src": [
      "'self'",
      "data:",
      "blob:",
      "https://*.public.blob.vercel-storage.com",
      // Même hébergeur pour les éventuelles vidéos d'actualité en lecteur HTML5.
      "https://upload.fs.fr",
      apiOrigin,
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

  return Object.entries(directives)
    .map(([directive, values]) => `${directive} ${values.join(" ")}`)
    .join("; ");
}
