import { withBotId } from "botid/next/config";
import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./lib/security/headers";
import { buildImageRemotePatterns } from "./lib/security/image-hosts";

const basePath = process.env.IS_DEMO === "1" ? "/demo" : "";
const isProd = process.env.NODE_ENV === "production";
const isCloudflareTarget =
  process.env.BUILD_TARGET?.trim().toLowerCase() === "cloudflare" ||
  process.env.WORKERS_CI === "1" ||
  process.env.CF_PAGES === "1";
const isNetlifyTarget =
  process.env.NETLIFY === "true" ||
  process.env.NETLIFY === "1" ||
  process.env.BUILD_TARGET?.trim().toLowerCase() === "netlify" ||
  process.env.NEXT_PUBLIC_DEPLOY_TARGET?.trim().toLowerCase() === "netlify";
const deployTarget = isCloudflareTarget
  ? "cloudflare"
  : isNetlifyTarget
    ? "netlify"
    : "vercel";
// Identifiant déterministe commun au bundle client et au serveur hors Vercel.
const webBuildId =
  process.env.VERCEL_DEPLOYMENT_ID ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.WORKERS_CI_COMMIT_SHA ||
  process.env.CF_PAGES_COMMIT_SHA ||
  process.env.DEPLOY_ID ||
  process.env.COMMIT_REF ||
  process.env.GITHUB_SHA ||
  "local-build";

/**
 * Origines autorisées pour les Next.js Server Actions sur Cloudflare Workers
 * et Netlify.
 *
 * OpenNext (Cloudflare) et le Next.js Runtime Netlify relaient
 * `x-forwarded-host` depuis leur CDN Edge : déclarer les domaines de production
 * et les sous-domaines preview (`*.workers.dev`, `*.pages.dev`, `*.netlify.app`)
 * empêche Next.js de rejeter les Server Actions (`POST /login`, `/register`,
 * support, etc.) en `Invalid Server Actions request` (HTTP 500 côté client).
 * Sur Vercel, ce bloc n'est pas injecté afin de conserver le comportement natif.
 */
const proxyServerActionAllowedOrigins = (() => {
  const hosts = new Set<string>(["m-ai.fr", "*.m-ai.fr"]);
  if (isCloudflareTarget) {
    hosts.add("*.workers.dev");
    hosts.add("**.workers.dev");
    hosts.add("*.pages.dev");
    hosts.add("**.pages.dev");
  }
  if (isNetlifyTarget) {
    hosts.add("*.netlify.app");
    hosts.add("**.netlify.app");
  }
  const addOriginHost = (raw?: string) => {
    if (!raw) return;
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      // Autoriser aussi les motifs joker d'hôtes (`*.netlify.app`,
      // `https://*.netlify.app`) sans les faire rejeter par `new URL(...)`.
      const withoutScheme = trimmed
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")
        .toLowerCase();
      if (
        withoutScheme &&
        /^(?:\*{1,2}\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?$/.test(
          withoutScheme
        )
      ) {
        hosts.add(withoutScheme);
        continue;
      }
      try {
        const parsed = new URL(
          trimmed.includes("://") ? trimmed : `https://${trimmed}`
        );
        if (parsed.host) {
          hosts.add(parsed.host.toLowerCase());
        }
      } catch {
        // Entrée illisible ignorée (fail-safe).
      }
    }
  };
  addOriginHost(process.env.APP_URL);
  addOriginHost(process.env.NEXTAUTH_URL);
  addOriginHost(process.env.NEXT_PUBLIC_APP_URL);
  addOriginHost(process.env.MAI_OAUTH_REDIRECT_BASE_URL);
  addOriginHost(process.env.MAI_OAUTH_PREVIEW_ALLOWED_ORIGINS);
  if (isCloudflareTarget) {
    addOriginHost(process.env.CF_PAGES_URL);
  }
  if (isNetlifyTarget) {
    addOriginHost(process.env.URL);
    addOriginHost(process.env.DEPLOY_PRIME_URL);
    addOriginHost(process.env.DEPLOY_URL);
  }
  return [...hosts];
})();

/**
 * HÔTES MÉDIA VIBE EXPOSÉS AU CLIENT.
 *
 * Le navigateur ne peut pas lire `S3_PUBLIC_URL` (ni aucun secret de
 * stockage). `MediaCarousel` et `PostCard` doivent pourtant refuser une URL
 * étrangère : la liste des hôtes autorisés est donc inlinée au build sous
 * `NEXT_PUBLIC_VIBE_MEDIA_HOSTS`. Elle ne contient que des noms d'hôte, et
 * `lib/vibe/media-url.ts` y ajoute toujours les valeurs par défaut.
 */
const vibeMediaHosts = (() => {
  const hosts = new Set<string>([
    "s3.z1storage.com",
    "*.r2.dev",
    ...(process.env.VIBE_MEDIA_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((entry: string) => entry.trim().toLowerCase())
      .filter(Boolean),
  ]);
  const addUrl = (raw?: string) => {
    if (!raw) return;
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host) hosts.add(host);
    } catch {
      // Une valeur illisible est ignorée : la liste se resserre.
    }
  };
  addUrl(process.env.VIBE_CDN_URL);
  addUrl(process.env.S3_PUBLIC_URL);
  addUrl(process.env.Z1_PUBLIC_URL);
  addUrl(process.env.S3_ENDPOINT);
  addUrl(process.env.Z1_ENDPOINT);
  for (let index = 1; index <= 10; index += 1) {
    addUrl(process.env[`S3_PUBLIC_URL_${index}`]);
    addUrl(process.env[`S3_PUBLIC_URL${index}`]);
    addUrl(process.env[`Z1_PUBLIC_URL_${index}`]);
    addUrl(process.env[`Z1_PUBLIC_URL${index}`]);
  }
  return [...hosts].join(",");
})();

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
    // Sur Netlify, les conteneurs exposent de nombreux vCPU pour une RAM
    // plafonnée sans swap : borner à 2 travailleurs par défaut évite un OOM
    // lors de la collecte des pages et du pré-rendu statique.
    return isNetlifyTarget ? 2 : undefined;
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

// En-têtes statiques testables, définis une seule fois dans
// `lib/security/headers.ts` (COOP, CORP, HSTS preload, Permissions-Policy).
const securityHeaders = buildSecurityHeaders({ isProd });

const nextConfig: NextConfig = {
  // pdfkit lit ses métriques de police sur le disque. Le bundler les perd :
  // on le laisse à Node, comme une dépendance native.
  serverExternalPackages: ["pdfkit"],
  ...(basePath
    ? {
        assetPrefix: "/demo-assets",
        basePath,
      }
    : {}),
  async redirects() {
    const assetRedirects = [
      // Q1 (NET-03 / NET-05) : redirections permanentes des anciennes URL PNG
      // du Site vers leur équivalent WebP dédupliqué (liens externes / cache).
      {
        destination: "/site/icon-25.webp",
        permanent: true,
        source: "/site/icon-25.png",
      },
      {
        destination: "/site/mai-3-oss/mAI-3-OSS.webp",
        permanent: true,
        source: "/site/icon-3.png",
      },
      {
        destination: "/site/mai-3-oss/mAI-3-OSS.webp",
        permanent: true,
        source: "/site/mai-3-oss/mAI-3-OSS.png",
      },
      {
        destination: "/site/mai-3-oss/mAI-3-OSS-Coder.webp",
        permanent: true,
        source: "/site/mai-3-oss/mAI-3-OSS-Coder.png",
      },
      {
        destination: "/site/mai-3-omni/icon.webp",
        permanent: true,
        source: "/site/mai-3-oss/mAI-3-OSS-Omni.png",
      },
      {
        destination: "/site/mai-3-omni/icon.webp",
        permanent: true,
        source: "/site/mai-3-omni/mAI-3-Omni.png",
      },
      {
        destination: "/site/mai-3-omni/icon.webp",
        permanent: true,
        source: "/site/mai-3-omni/icon.png",
      },
      {
        destination: "/site/mai-3-opal/icon.webp",
        permanent: true,
        source: "/site/mai-3-opal/mAI-3-Opal.png",
      },
      {
        destination: "/site/mai-3-opal/icon.webp",
        permanent: true,
        source: "/site/mai-3-opal/icon.png",
      },
      {
        destination: "/site/mai-3-apex/icon.webp",
        permanent: true,
        source: "/site/mai-3-apex/mAI-3-Apex.png",
      },
      {
        destination: "/site/mai-3-apex/icon.webp",
        permanent: true,
        source: "/site/mai-3-apex/icon.png",
      },
      {
        destination: "/site/mai-2.5-opal/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-opal/mAI-2.5-Opal.png",
      },
      {
        destination: "/site/mai-2.5-opal/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-opal/icon.png",
      },
      {
        destination: "/site/mai-2.5-apex/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-apex/mAI-2.5-Apex.png",
      },
      {
        destination: "/site/mai-2.5-apex/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-apex/icon.png",
      },
      {
        destination: "/site/mai-2.5-omni/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-omni/mAI-2.5-Omni.png",
      },
      {
        destination: "/site/mai-2.5-omni/icon.webp",
        permanent: true,
        source: "/site/mai-2.5-omni/icon.png",
      },
      {
        destination: "/site/mai-2/mai-2-169.webp",
        permanent: true,
        source: "/site/mai-2/mai-2-169.png",
      },
      {
        destination: "/site/mai-2/icon.webp",
        permanent: true,
        source: "/site/mai-2/icon.png",
      },
      {
        destination: "/site/mai-2/mai-galaxy.webp",
        permanent: true,
        source: "/site/mai-2/mai-galaxy.png",
      },
      {
        destination: "/site/mai-1.5-light/mAI-1.5-Light.webp",
        permanent: true,
        source: "/site/mai-1.5-light/mAI-1.5-Light.png",
      },
      {
        destination: "/site/mai-1.5-apex/mAI-1.5-Apex.webp",
        permanent: true,
        source: "/site/mai-1.5-apex/mAI-1.5-Apex.png",
      },
      {
        destination: "/site/mai-1.5-opal/mAI-1.5-Opal.webp",
        permanent: true,
        source: "/site/mai-1.5-opal/mAI-1.5-Opal.png",
      },
      {
        destination: "/site/mai-1.2-light/mai-1.2-light.webp",
        permanent: true,
        source: "/site/mai-1.2-light/mai-1.2-light.png",
      },
      {
        destination: "/site/mai-1.2-apex/mai-1.2-apex.webp",
        permanent: true,
        source: "/site/mai-1.2-apex/mai-1.2-apex.png",
      },
      {
        destination: "/site/mai-1.2-opal/mai-1.2-opal.webp",
        permanent: true,
        source: "/site/mai-1.2-opal/mai-1.2-opal.png",
      },
      {
        destination: "/site/mai-1/mai-1-carre.webp",
        permanent: true,
        source: "/site/mai-1/mai-1-carre.png",
      },
      {
        destination: "/site/mai-1/mai-1.webp",
        permanent: true,
        source: "/site/mai-1/mai-1.png",
      },
      {
        destination: "/site/mai-1/mai-1-benchmark-1.webp",
        permanent: true,
        source: "/site/mai-1/mai-1-benchmark-1.png",
      },
      {
        destination: "/site/mai-1/mai-1-benchmark-2.webp",
        permanent: true,
        source: "/site/mai-1/mai-1-benchmark-2.png",
      },
      {
        destination: "/site/mai-1-light/mai-1-light-carre.webp",
        permanent: true,
        source: "/site/mai-1-light/mai-1-light-carre.png",
      },
      {
        destination: "/site/mai-1-light/mai-1-light.webp",
        permanent: true,
        source: "/site/mai-1-light/mai-1-light.png",
      },
      {
        destination: "/site/mai-1-light/mai-1-light-benchmark-1.webp",
        permanent: true,
        source: "/site/mai-1-light/mai-1-light-benchmark-1.png",
      },
      {
        destination: "/site/mai-1-light/mai-1-light-benchmark-2.webp",
        permanent: true,
        source: "/site/mai-1-light/mai-1-light-benchmark-2.png",
      },
      {
        destination: "/site/snob.webp",
        permanent: true,
        source: "/site/snob.png",
      },
    ];
    if (basePath) {
      return [
        {
          basePath: false,
          destination: basePath,
          permanent: false,
          source: "/",
        },
        ...assetRedirects,
      ];
    }
    return assetRedirects;
  },
  // Sur Cloudflare Workers (`workerd`), `cacheComponents: true` déclenche
  // l'ordonnanceur `createAtomicTimerGroup` / `fast-set-immediate` qui dépend
  // des timers Node.js (`_idleStart` libuv) et provoque un blocage de requête
  // (« Worker's code had hung », opennextjs-cloudflare#1318 / #1542).
  // On le désactive uniquement sur cible Cloudflare tout en conservant
  // `experimental.useCache: true` pour les directives `"use cache"`.
  cacheComponents: !isCloudflareTarget,
  devIndicators: false,
  // Désactiver les source maps de pré-rendu sur Netlify réduit le pic mémoire
  // pendant `next build` sans toucher au diagnostic Vercel ou local.
  enablePrerenderSourceMaps: !isNetlifyTarget,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_DEPLOY_TARGET: deployTarget,
    NEXT_PUBLIC_MAI_WEB_BUILD_ID: webBuildId,
    // Métadonnées publiques du déploiement Netlify inlinées au build : Netlify
    // ne propage pas toujours `CONTEXT`, `BRANCH`, `DEPLOY_PRIME_URL` ni
    // `DEPLOY_URL` dans `process.env` des Functions au runtime.
    ...(isNetlifyTarget
      ? {
          NEXT_PUBLIC_NETLIFY_BRANCH: process.env.BRANCH?.trim() ?? "",
          NEXT_PUBLIC_NETLIFY_CONTEXT:
            process.env.CONTEXT?.trim().toLowerCase() ||
            (process.env.MAI_DEPLOY_ENV?.trim().toLowerCase() === "preview"
              ? "deploy-preview"
              : ""),
          NEXT_PUBLIC_NETLIFY_DEPLOY_PRIME_URL:
            process.env.DEPLOY_PRIME_URL?.trim() ?? "",
          NEXT_PUBLIC_NETLIFY_DEPLOY_URL: process.env.DEPLOY_URL?.trim() ?? "",
        }
      : {}),
    // Hôtes média acceptés par le rendu Vibe (voir `lib/vibe/media-url.ts`).
    NEXT_PUBLIC_VIBE_MEDIA_HOSTS: vibeMediaHosts,
  },
  experimental: {
    cachedNavigations: !isCloudflareTarget,
    // Plafond de mémoire : le nombre de processus de compilation est BORNE
    // par `MAI_BUILD_WORKERS` quand la variable est posée. Sans elle, Next.js
    // prend `cpus - 1` — sept compilations en parallèle sur un portable de
    // 6 Go, où le build se fait tuer avant d'arriver au bout.
    ...(buildWorkers ? { cpus: buildWorkers } : {}),
    // Sur Cloudflare Workers, le CSS est servi depuis le CDN d'assets statiques
    // (`ASSETS`) plutôt qu'inliné dans les manifestes serveur (`load-manifest.js`),
    // ce qui évite de gonfler le bundle Worker au-delà du plafond de 64 MiB.
    inlineCss: !isCloudflareTarget,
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
    prefetchInlining: !isCloudflareTarget,
    ...(isCloudflareTarget || isNetlifyTarget
      ? {
          serverActions: {
            allowedOrigins: proxyServerActionAllowedOrigins,
          },
        }
      : {}),
    // CSP par hachage (Subresource Integrity) compatible avec le pré-rendu
    // statique (`cacheComponents: true`) sans `'unsafe-inline'` sur Vercel.
    // Sur Cloudflare Workers et Netlify, `proxy.ts` applique déjà un nonce CSP
    // par requête ; omettre le manifeste SRI allège le bundle Worker et évite
    // tout conflit d'empreinte avec les réécritures CDN Netlify.
    ...(isCloudflareTarget || isNetlifyTarget
      ? {}
      : {
          sri: {
            algorithm: "sha256" as const,
          },
        }),
    // Aucun cache .next restauré en CI ; sur Netlify l'écriture concurrente du
    // cache disque avec TypeScript 7 fait exploser le pic RAM du conteneur.
    turbopackFileSystemCacheForBuild:
      process.env.GITHUB_ACTIONS !== "true" &&
      !isNetlifyTarget &&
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
    // Conserve `"use cache"`, `cacheLife()` et `cacheTag()` sur Cloudflare
    // Workers alors que `cacheComponents` y est désactivé (voir ci-dessus).
    ...(isCloudflareTarget ? { useCache: true } : {}),
  },
  async headers() {
    // La CSP n'est PLUS déclarée ici : elle est construite par requête dans
    // `proxy.ts` (`lib/security/csp.ts`), seule façon de poser un nonce unique
    // et donc de retirer `'unsafe-inline'` de `script-src`. Deux en-têtes CSP
    // pour la même réponse seraient intersectés par le navigateur, et le
    // second — sans nonce — bloquerait les scripts de Next.js.
    return [
      {
        headers: [...securityHeaders],
        source: "/(.*)",
      },
      // Service worker hôte : jamais mis en cache HTTP afin de déployer toute
      // mise à jour immédiatement et d'appliquer une CSP dédiée stricte.
      {
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
        source: "/sw.js",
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
      // Pistes audio et pochettes pré-extraites de mAI Music : servies
      // directement par le CDN statique avec un cache long, sans mobiliser le
      // CPU serverless.
      {
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
        source: "/music/:path*.mp3",
      },
      {
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=604800, stale-while-revalidate=86400",
          },
        ],
        source: "/music/covers/:path*",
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
    // Aligné sur l'`img-src` de la CSP : les deux listes sont construites par
    // `lib/security/image-hosts.ts`, avec un `pathname` borné pour chaque hôte.
    remotePatterns: buildImageRemotePatterns(),
    // Sur Cloudflare Workers, le binaire natif `sharp` est indisponible et le
    // budget CPU Free (10 ms) interdit l'optimisation d'image dans le Worker.
    ...(isCloudflareTarget ? { unoptimized: true } : {}),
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
  // Les contenus Site, le catalogue Music et le curriculum Quizzly sont déjà
  // précompilés en manifestes au build ou lus depuis PostgreSQL : exclure
  // `./lib/content/**`, `./lib/quizzly/curriculum/**` (72 Mo) et
  // `./public/music/**` (141 Mo) réduit drastiquement les cold starts et évite
  // l'éclatement des fonctions Vercel au-delà du plafond Hobby (12 fonctions).
  outputFileTracingExcludes: {
    "/*": [
      "./.freebuff/**",
      "./.github/**",
      "./apps/code/**",
      "./apps/desktop/**",
      "./apps/mobile/**",
      "./apps/vibe/**",
      "./docs/**",
      "./lib/content/**",
      "./lib/quizzly/curriculum/**",
      "./public/music/**",
      "./tests/**",
      "./tools/mai-rename/**",
      // Sur Cloudflare Workers, exclure également les modules natifs/disque
      // (sharp, pdfkit, nodemailer, otel, redis) afin de rester largement sous
      // le plafond d'upload Worker.
      ...(isCloudflareTarget
        ? [
            "./node_modules/@ai-sdk/otel/**",
            "./node_modules/@img/**",
            "./node_modules/@redis/**",
            "./node_modules/@vercel/otel/**",
            "./node_modules/nodemailer/**",
            "./node_modules/pdfkit/**",
            "./node_modules/redis/**",
            "./node_modules/resumable-stream/**",
            "./node_modules/sharp/**",
          ]
        : []),
    ],
    "/api/code/**": [
      "./lib/content/**",
      "./lib/quizzly/**",
      "./public/**",
      "./scripts/**",
    ],
  },
  // Les actualités, la documentation, les fiches modèles et les changelogs
  // sont précompilés au build dans `lib/site/content-manifest.generated.mjs`
  // (inclus directement dans le bundle JS) : inutile de tracer `lib/content/`
  // ni `CHANGELOG.md` sur chaque route Vercel. Seul le démon navigateur de
  // repli reste tracé pour les routes May Computer hors Cloudflare.
  // Les clés sont triées : Biome l'exige.
  outputFileTracingIncludes: isCloudflareTarget
    ? {}
    : {
        "/api/agent": ["./scripts/may-computer/browser-daemon.mjs"],
        "/api/computer/input": ["./scripts/may-computer/browser-daemon.mjs"],
        "/api/computer/live": ["./scripts/may-computer/browser-daemon.mjs"],
        "/api/may/computer/input": [
          "./scripts/may-computer/browser-daemon.mjs",
        ],
        "/api/may/computer/live": ["./scripts/may-computer/browser-daemon.mjs"],
      },
  partialPrefetching: !isCloudflareTarget,
  poweredByHeader: false,
  reactCompiler: true,
  // Sur cible Cloudflare Workers uniquement, remplacer les modules serveur
  // natifs/disque désactivés (`pdfkit`, `pdf-parse`, `nodemailer`, `sharp`)
  // par un stub léger afin de rester largement sous le plafond d'upload Worker.
  // `turbopack.root` reste volontairement absent (voir commentaire ci-dessous).
  ...(isCloudflareTarget
    ? {
        turbopack: {
          resolveAlias: {
            "@ai-sdk/otel": "./lib/runtime/cf-disabled-stub.ts",
            "@vercel/otel": "./lib/runtime/cf-disabled-stub.ts",
            nodemailer: "./lib/runtime/cf-disabled-stub.ts",
            "pdf-parse": "./lib/runtime/cf-disabled-stub.ts",
            pdfkit: "./lib/runtime/cf-disabled-stub.ts",
            redis: "./lib/runtime/cf-disabled-stub.ts",
            "resumable-stream": "./lib/runtime/cf-disabled-stub.ts",
            sharp: "./lib/runtime/cf-disabled-stub.ts",
          },
        },
      }
    : {}),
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
   * Le définir (`root: process.cwd()`)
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

// BotID est propre au réseau Edge Vercel : le désactiver sur Cloudflare et
// Netlify évite des rewrites vers `api.vercel.com/bot-protection` et des refus
// sur les routes POST protégées tout en conservant le flux Vercel intact.
export default isCloudflareTarget || isNetlifyTarget
  ? nextConfig
  : withBotId(nextConfig);
