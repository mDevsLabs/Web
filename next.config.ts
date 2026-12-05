import { randomUUID } from "node:crypto";
import { withBotId } from "botid/next/config";
import type { NextConfig } from "next";

const basePath = process.env.IS_DEMO === "1" ? "/demo" : "";
const isDev = process.env.NODE_ENV === "development";
const isProd = process.env.NODE_ENV === "production";
// Identifiant commun au bundle client et au serveur, même sans numéro de release.
const webBuildId = process.env.VERCEL_DEPLOYMENT_ID || randomUUID();

/**
 * NOMBRE DE TRAVAILLEURS DE COMPILATION — PLAFOND DE MÉMOIRE.
 *
 * Next.js lance un processus de compilation par tâche : un serveur de
 * 6 Go peut passer en build à plus de 4 Go de Resident Set, et le build
 * s'interrompt alors que rien ne l'explique dans la sortie.
 *
 * `MAI_BUILD_WORKERS` borne ce nombre. Sans lui, Next.js prend
 * `cpus - 1` : sur une machine de bureau à 8 cœurs, c'est sept processus
 * de compilation en parallèle pour un graphe qui n'en demande pas tant.
 *
 * La valeur est volontairement lue AU DÉMARRAGE du build (et non
 * recalculée) : `next.config.ts` est évalué une fois, avant toute
 * compilation, et c'est là que la valeur doit être lue.
 */
const buildWorkers = (() => {
  const brut = process.env.MAI_BUILD_WORKERS?.trim();
  if (!brut) {
    return;
  }
  const nombre = Number.parseInt(brut, 10);
  // Une valeur illisible ne doit pas désordonner le build : on retombe
  // alors sur le comportement par défaut de Next.js.
  if (!Number.isFinite(nombre) || nombre < 1) {
    console.warn(
      `[next] MAI_BUILD_WORKERS="${brut}" est illisible : le build utilise le nombre de travailleurs par défaut.`
    );
    return;
  }
  return nombre;
})();

// CSP pragmatique : pas de nonce (incompatible avec cacheComponents/PPR, qui
// sert du HTML statique partagé). Les hôtes externes reflètent les usages
// réels du code (Pyodide jsdelivr, sandbox srcDoc tailwind/unpkg, kroki.io,
// uploads Vercel Blob, stockage S3/R2 des fichiers cloud & avatars,
// images de secours picsum). BotID et le streaming passent par 'self'.
function buildContentSecurityPolicy(): string {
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
  const storageHosts = ["https://s3.z1storage.com", "https://*.r2.dev"];
  const directives: Record<string, string[]> = {
    "base-uri": ["'self'"],
    "connect-src": [
      "'self'",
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
    "frame-src": [
      "'self'",
      "blob:",
      "data:",
      "https://*.public.blob.vercel-storage.com",
      // Les vidéos de présentation des modèles et la carte d'actualité mAI-2
      // sont des embeds YouTube : sans ces origines, l'iframe restérait blanche.
      "https://www.youtube.com",
      "https://www.youtube-nocookie.com",
      ...storageHosts,
    ],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://*.public.blob.vercel-storage.com",
      "https://avatar.vercel.sh",
      "https://models.dev",
      // Icônes des sites dans les résultats de recherche (mAI Search et
      // résultats web du chat). Le service S2 de Google est déprécié : il
      // renvoie des 404 et fait échouer l'affichage de l'icône.
      "https://favicon.im",
      "https://picsum.photos",
      "https://api.dicebear.com",
      // Hébergeur historique des visuels du Site (apps/site/docs/news) :
      // sans lui, les couvertures d'actualités restaient cassées (alt visible).
      "https://upload.fs.fr",
      // Vignettes de couverture des vidéos YouTube (cartes d'actualité).
      "https://i.ytimg.com",
      apiOrigin,
      ...storageHosts,
    ],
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
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      "https://cdn.jsdelivr.net",
      "https://cdn.tailwindcss.com",
      "https://unpkg.com",
      // Blackline compile le WebAssembly de sa physique (Rapier). N'autorise
      // QUE la compilation Wasm, pas `eval` sur du JavaScript.
      "'wasm-unsafe-eval'",
      ...(isDev ? ["'unsafe-eval'"] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
    "worker-src": ["'self'", "blob:"],
  };

  // Point de rapport CSP : report-uri /api/security/csp-report
  return Object.entries(directives)
    .map(([directive, values]) => `${directive} ${values.join(" ")}`)
    .join("; ");
}

const securityHeaders = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    // Redondance assumée avec `frame-ancestors 'none'` pour les navigateurs
    // qui ne comprennent pas CSP. Ni le framework ni le backend ne
    // positionnaient cet en-tête sur l'application.
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value:
      "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  },
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  // pdfkit lit ses métriques de police sur le disque. Le bundler les perd :
  // on le laisse à Node, comme une dépendance native.
  serverExternalPackages: ["pdfkit"],
  ...(basePath
    ? {
        assetPrefix: "/demo-assets",
        basePath,
        redirects: async () => [
          {
            basePath: false,
            destination: basePath,
            permanent: false,
            source: "/",
          },
        ],
      }
    : {}),
  cacheComponents: true,
  devIndicators: false,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_MAI_WEB_BUILD_ID: webBuildId,
  },
  experimental: {
    cachedNavigations: true,
    // Plafond de mémoire : le nombre de processus de compilation est BORNE
    // par `MAI_BUILD_WORKERS` quand la variable est posée. Sans elle, Next.js
    // prend `cpus - 1` — sept compilations en parallèle sur un portable de
    // 6 Go, où le build se fait tuer avant d'arriver au bout.
    ...(buildWorkers ? { cpus: buildWorkers } : {}),
    inlineCss: true,
    // Barils d'exports massivement importés : sans cette liste, chaque fichier
    // qui écrit `import { X } from "pkg"` tire la barre entière dans le graphe
    // de compilation. `@mdevs/icons` est importé par 315 fichiers, `sonner` par
    // 70, `framer-motion` et `radix-ui` par une vingtaine chacun — c'est le
    // premier coût de compilation à froid du mode dev.
    //
    // `recharts` est absent ici car Next.js l'optimise déjà par défaut
    // (node_modules/next/dist/docs/…/optimizePackageImports.md) : le lister
    // ne ferait qu'ajouter une clé trompeuse.
    //
    // `@mdevs/ui` est volontairement exclu : son manifeste déclare
    // `sideEffects: ["**/*.css"]`, et la transformation en imports profonds peut
    // emporter les styles avec eux. Un gain de compilation ne vaut pas une
    // interface déroulée.
    optimizePackageImports: [
      "@mdevs/icons",
      "@streamdown/code",
      "@streamdown/math",
      "@streamdown/mermaid",
      "cmdk",
      "date-fns",
      "framer-motion",
      "katex",
      "mermaid",
      "motion",
      "radix-ui",
      "shiki",
      "sonner",
    ],
    prefetchInlining: true,
    // Aucun cache .next restauré en CI ; option locale pour les disques contraints.
    turbopackFileSystemCacheForBuild:
      process.env.GITHUB_ACTIONS !== "true" &&
      process.env.MAI_DISABLE_BUILD_CACHE !== "1",
    // Désactivé : provoque un panic Turbopack (inner_of_upper_lost_follower)
    // quand le cache sur disque se corrompt. À réactiver quand Next.js aura
    // corrigé le bug — https://github.com/vercel/next.js/discussions
    //
    // Marche de re-test, pour ne pas la refaire deviner : `rm -rf .next`, passer
    // cette valeur à `true` sur une branche dédiée, chronométrer deux demarrages
    // froids puis la premiere requete `/settings`. En cas de panic, reverter —
    // le cache corrompu survit au changement de code.
    turbopackFileSystemCacheForDev: false,
  },
  async headers() {
    // CSP_REPORT_ONLY=1 permet un premier déploiement en observation seule.
    const cspHeaderKey =
      process.env.CSP_REPORT_ONLY === "1"
        ? "Content-Security-Policy-Report-Only"
        : "Content-Security-Policy";
    return [
      {
        headers: [
          {
            key: cspHeaderKey,
            value: buildContentSecurityPolicy(),
          },
          ...securityHeaders,
        ],
        source: "/(.*)",
      },
      // Artefacts du jeu Blackline. Les chunks À NOM HACHÉ peuvent être mis en
      // cache indéfiniment. L'entrée `blackline.js` porte un nom FIXE : son
      // contenu change à chaque build et référence des chunks hachés. La mettre
      // en cache un an servait l'ancien plan de chargement après un déploiement
      // et pouvait demander des chunks supprimés. Règle spécifique APRÈS la
      // règle générique : elle écrase le Cache-Control pour cette entrée.
      {
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
        source: "/blackline/assets/:path*",
      },
      {
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, must-revalidate",
          },
        ],
        source: "/blackline/assets/blackline.js",
      },
      {
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800",
          },
        ],
        source: "/blackline/fonts/:path*",
      },
      // Icônes de laboratoires des modèles. Leur nom ne change pas quand le
      // dessin change : un cache immuable serait trompeur. En revanche, ces
      // fichiers sont servis par notre propre CDN et ne changent que lors
      // d'une mise à jour du catalogue — une semaine de cache évite de
      // revalider 35 icônes à chaque ouverture du sélecteur.
      {
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
        source: "/models/:path*.svg",
      },
    ];
  },
  images: {
    // Tailles réellement rendues. Les valeurs par défaut commencent à 640 px,
    // ce qui fait télécharger une image de 500 Ko à un logo de 24 px.
    deviceSizes: [360, 640, 768, 1024, 1280, 1536, 1920],
    // AVIF d'abord : sans `formats`, le défaut est webp seul et le format le
    // plus efficace n'est jamais négocié.
    formats: ["image/avif", "image/webp"],
    imageSizes: [16, 24, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // Aligné sur l'`img-src` de la CSP ci-dessus : les deux listes doivent
    // accepter les mêmes sources, sinon une URL d'avatar autorisée par la CSP
    // échoue à l'optimisation et l'image ne s'affiche pas.
    qualities: [60, 75, 90],
    remotePatterns: [
      {
        hostname: "avatar.vercel.sh",
      },
      {
        hostname: "*.public.blob.vercel-storage.com",
        protocol: "https",
      },
      {
        hostname: "models.dev",
        protocol: "https",
      },
      // Stockage des fichiers cloud (S3/R2), déjà autorisé par la CSP.
      {
        hostname: "s3.z1storage.com",
        protocol: "https",
      },
      {
        hostname: "*.r2.dev",
        protocol: "https",
      },
      // Les trois hôtes suivants figuraient dans l'`img-src` de la CSP sans être
      // dans cette liste : la politique les admettait, l'optimiseur les refusait.
      // Un `<Image>` pointant sur l'un d'eux renvoyait une erreur au lieu d'une
      // image — et en `next/image` non optimisé, le contraste entre les deux
      // listes passait inaperçu jusqu'à l'affichage.
      {
        hostname: "api.dicebear.com",
        protocol: "https",
      },
      {
        hostname: "picsum.photos",
        protocol: "https",
      },
      // Icônes des sites dans les résultats de recherche. Aligné sur
      // l'`img-src` de la CSP ci-dessus : les deux listes doivent accepter les
      // mêmes sources, sinon l'icône est refusée par le navigateur.
      //
      // `www.google.com` n'est plus dans cette liste : il n'y servait qu'aux
      // favicons, via le service S2 — déprécié et remplacé par `favicon.im`.
      {
        hostname: "favicon.im",
        protocol: "https",
      },
    ],
  },
  logging: {
    fetches: {
      fullUrl: false,
    },
    incomingRequests: false,
  },
  // Poids des fonctions Vercel. Le traceur suit les lectures dynamiques
  // (`path.join(process.cwd(), …)`) jusqu'à des dossiers entiers. Aucune route
  // ne lit `docs/` racine, les applications natives ni les tests à l'exécution.
  // Les clés sont comparées en « contient » par Next (collect-build-traces.js) :
  // `/*` vise toutes les routes, `/site` toutes celles du Site (pages et
  // `/api/site/**`). Le curriculum reste tracé pour les routes Quizzly, seules
  // à le lire (lib/quizzly/load.ts).
  outputFileTracingExcludes: {
    "/*": [
      "./.github/**",
      "./apps/coder/**",
      "./apps/desktop/**",
      "./apps/mobile/**",
      "./docs/**",
      "./tests/**",
    ],
    "/site": ["./lib/quizzly/curriculum/**"],
  },
  // Les pages du Site lisent leur contenu sur le système de fichiers à
  // l'exécution : les actualités (lib/site/news.ts), les fiches modèles
  // (lib/site/models.ts) et les journaux de version (lib/site/changelog.ts).
  // Sans ces entrées, un build tracé (standalone) les oublierait et les
  // pages seraient vides. Les clés sont triées : Biome l'exige.
  outputFileTracingIncludes: {
    "/changelog": ["./CHANGELOG.md"],
    "/site": ["./apps/site/docs/news/**"],
    "/site/changelog": ["./apps/site/docs/*/changelog/CHANGELOG.md"],
    "/site/changelog/mai": ["./apps/site/docs/*/changelog/CHANGELOG.md"],
    "/site/changelog/msearch": ["./apps/site/docs/*/changelog/CHANGELOG.md"],
    // Fiches des modèles (lib/site/models.ts), lues à l'exécution.
    "/site/models": ["./apps/site/docs/*/README.md"],
    "/site/models/[id]": ["./apps/site/docs/*/README.md"],
    "/site/news": ["./apps/site/docs/news/**"],
    "/site/news/[slug]": ["./apps/site/docs/news/**"],
  },
  partialPrefetching: true,
  poweredByHeader: false,
  reactCompiler: true,
  /**
   * Vibe nomme les profils `/@pseudo` : la barre latérale, les notifications,
   * la recherche et le partage construisent tous leurs liens ainsi, et la barre
   * latérale compare même `location.pathname` à `/@pseudo` pour marquer l'onglet
   * actif. `/vibe/@pseudo` doit donc répondre. L'App Router ne peut pas porter
   * un dossier `@[username]` (le préfixe `@` y désigne un slot parallèle) : on
   * réécrit donc vers la route `/vibe/u/[username]`, qui rend la même page.
   * La réécriture laisse l'URL visible en `/vibe/@pseudo` — les liens copiés et
   * partagés restent ceux de Vibe.
   *
   * Les deux chemins d'écriture de chemins (rewrites et basePath) sont
   * préfixés automatiquement par Next en mode démo.
   */
  async rewrites() {
    return [
      {
        destination: "/vibe/u/:username",
        source: "/vibe/@:username",
      },
      // Alias produit : l'application s'appelle « Code » dans le menu du logo
      // et le réglage « Menu favori », mais la route canonique est /coder.
      // Une REWRITE et non une redirection : Next 16 n'accepte ici que les
      // champs source/destination, et l'URL visible reste /code — les liens
      // partagés portent le nom affiché.
      {
        destination: "/coder",
        source: "/code",
      },
      {
        destination: "/coder/:path*",
        source: "/code/:path*",
      },
    ];
  },
  /*
   * `turbopack.root` — volontairement ABSENT, malgré l'avertissement affiché :
   *
   *   « Next.js ignored pnpm-lock.yaml in C:\Users\<user> because it is outside
   *     the current Git repository. To use this directory, set turbopack.root »
   *
   * Le définir (`root: process.cwd()`, le motif de apps/site/next.config.ts)
   * casse la résolution des polices : `app/layout.tsx` ne charge plus, et le
   * journal de dev remplit « Module not found: Can't resolve
   * '@vercel/turbopack-next/internal/font/google/font' » — l'import mapping
   * interne de `next/font/google` ne retrouve plus ses entrées quand la racine
   * épinglée contient un espace (« Dossiers Mathias »). Vérifié en comparant deux
   * demarrages, erreurs de police d'un cote, zero de l'autre.
   *
   * L'avertissement est cosmétique : Turbopack ignore un lockfile étranger, ce
   * qui est le comportement voulu. Ne pas « réparer » sans re-tester /login et
   * /settings complet.
   */
};

export default withBotId(nextConfig);
