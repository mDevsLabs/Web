import { type NextRequest, NextResponse } from "next/server";
import { API_ERROR_STATUS } from "./lib/api/error-codes";
import { DEFAULT_MESSAGES_FR } from "./lib/api/error-messages";
import { isLiveSessionToken } from "./lib/auth/token-liveness";
import { isSignedSessionToken } from "./lib/auth/token-signature";
import { estChatPublic } from "./lib/chat/public-share-policy";
import {
  MAI_MAINTENANCE_BYPASS_COOKIE,
  MAI_SESSION_COOKIE_NAMES,
} from "./lib/constants";
import {
  isAllowedDevPreviewRequest,
  isDevPreviewEnabled,
} from "./lib/dev/preview";
import { isMaintenanceBypassValid } from "./lib/maintenance/maintenance-bypass";
import {
  estExempteDeMaintenance,
  estExempteLectureMaintenance,
  estPageMaintenance,
  MESSAGE_MAINTENANCE_API,
} from "./lib/maintenance/maintenance-policy";
import { getMaintenanceState } from "./lib/maintenance/maintenance-service";
import { estMusiquePublique } from "./lib/music/public-policy";
import { estPagePublique } from "./lib/pages/public-policy";
import {
  buildContentSecurityPolicy,
  generateCspNonce,
} from "./lib/security/csp";
import { origineConfiance } from "./lib/security/origine-confiance-pure";
import {
  cheminSansBasePath,
  doitAppliquerGardeCsrfProxy,
  estCheminStatiquePublic,
  estRouteApiAutonome,
  routeAutoriseFramesAppsCommunaute,
} from "./lib/security/proxy-policy";

/** Politique CSP minimale pour les réponses API JSON (aucun document HTML). */
const API_CONTENT_SECURITY_POLICY =
  "default-src 'none'; frame-ancestors 'none'";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const normalizedPath = cheminSansBasePath(pathname, base);
  const isApiPath =
    normalizedPath === "/api" || normalizedPath.startsWith("/api/");

  const cspHeaderKey =
    process.env.CSP_REPORT_ONLY === "1"
      ? "Content-Security-Policy-Report-Only"
      : "Content-Security-Policy";

  // Sur Vercel, `experimental.sri: { algorithm: "sha256" }` sécurise les
  // scripts des pages publiques pré-rendues (`/site/**`, `/changelog`) par
  // empreinte de contenu : éviter le nonce par requête et le clonage de
  // `request.headers` sur ces routes permet au CDN Vercel de servir en
  // `HIT`/`PRERENDER` (0 ms de Fluid Active CPU) sans réintroduire
  // `'unsafe-inline'`. Hors Vercel (Cloudflare, dev), le nonce par requête
  // reste appliqué.
  const isVercelStaticSriPage =
    process.env.VERCEL === "1" &&
    !isApiPath &&
    (normalizedPath === "/site" ||
      normalizedPath.startsWith("/site/") ||
      normalizedPath === "/changelog");

  // Sur `/api/*` (JSON/flux, jamais HTML) et sur les pages vitrines SRI Vercel,
  // inutile de générer un nonce crypto CSPRNG ni de cloner les en-têtes.
  let cachedHtmlCsp: { csp: string; nonce: string } | null = null;
  const getHtmlCsp = () => {
    if (!cachedHtmlCsp) {
      const nonce = generateCspNonce();
      cachedHtmlCsp = {
        csp: buildContentSecurityPolicy({
          allowCommunityAppFrames:
            routeAutoriseFramesAppsCommunaute(normalizedPath),
          nonce,
        }),
        nonce,
      };
    }
    return cachedHtmlCsp;
  };

  // Toute réponse du proxy porte la politique. Les documents rendus y gagnent
  // aussi le nonce côté REQUÊTE : c'est ce que Next.js lit pour estampiller
  // ses scripts inline.
  const continueWithCsp = () => {
    if (isApiPath) {
      const response = NextResponse.next();
      response.headers.set(cspHeaderKey, API_CONTENT_SECURITY_POLICY);
      return response;
    }
    if (isVercelStaticSriPage) {
      const response = NextResponse.next();
      response.headers.set(cspHeaderKey, buildContentSecurityPolicy());
      return response;
    }
    const { csp, nonce } = getHtmlCsp();
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("Content-Security-Policy", csp);
    requestHeaders.set("x-nonce", nonce);
    const response = NextResponse.next({
      request: { headers: requestHeaders },
    });
    response.headers.set(cspHeaderKey, csp);
    return response;
  };

  const withCsp = <T extends Response>(response: T): T => {
    response.headers.set(
      cspHeaderKey,
      isApiPath
        ? API_CONTENT_SECURITY_POLICY
        : isVercelStaticSriPage
          ? buildContentSecurityPolicy()
          : getHtmlCsp().csp
    );
    return response;
  };

  // Correspondance EXACTE (ou slash final) : `startsWith("/ping")` exemptait
  // aussi `/ping-pong-admin` et toute route future dont le nom commence par
  // « ping ». Le middleware ne doit jamais s'ouvrir par préfixe approximatif.
  const estSousChemin = (path: string, prefix: string) =>
    path === prefix || path.startsWith(`${prefix}/`);

  if (pathname === "/ping" || pathname === "/ping/") {
    return withCsp(new Response("pong", { status: 200 }));
  }

  // Garde CSRF centralisée pour toutes les mutations `/api/*` non exemptées
  // (évaluée avant maintenance, DB ou handler : 0 requête base sur CSRF rejeté).
  if (isApiPath) {
    const hasBearerAuthorization = /^bearer\s+\S+/i.test(
      request.headers.get("authorization") ?? ""
    );
    const hasSessionCookie = MAI_SESSION_COOKIE_NAMES.some((name) =>
      Boolean(request.cookies.get(name)?.value)
    );
    if (
      doitAppliquerGardeCsrfProxy({
        hasBearerAuthorization,
        hasSessionCookie,
        method: request.method,
        normalizedPath,
      }) &&
      !origineConfiance(request)
    ) {
      return withCsp(
        NextResponse.json(
          {
            code: "access_denied",
            message: "Origine de la requête non autorisée.",
            status: API_ERROR_STATUS.access_denied,
          },
          { status: API_ERROR_STATUS.access_denied }
        )
      );
    }
  }

  // Exemptions avant toute lecture de maintenance (NEON) :
  // /ping, script client BotID, routes CRON, /api/app-version, /api/health
  // et assets statiques visuels. Ainsi un appel anonyme ou un cron refusé
  // ne réveille jamais Postgres avant que la route ne vérifie son secret.
  if (estExempteLectureMaintenance(pathname, base)) {
    return continueWithCsp();
  }

  // Robot déjà classifié par BotID en bordure Vercel : refus immédiat sans
  // consulter la maintenance ni réveiller Neon.
  if (
    process.env.VERCEL === "1" &&
    request.headers.get("x-is-human") === "false"
  ) {
    return withCsp(
      NextResponse.json(
        {
          code: "access_denied",
          message: DEFAULT_MESSAGES_FR.access_denied,
          status: API_ERROR_STATUS.access_denied,
        },
        { status: API_ERROR_STATUS.access_denied }
      )
    );
  }

  // ─────────────────────────────────────────────
  // VÉRIFICATION DE LA PÉRIODE DE MAINTENANCE
  // ─────────────────────────────────────────────
  const isMaintenancePage = estPageMaintenance(pathname, base);

  const activeMaintenance = await getMaintenanceState();

  if (activeMaintenance) {
    const bypassToken = request.cookies.get(
      MAI_MAINTENANCE_BYPASS_COOKIE
    )?.value;
    const isBypassed = isMaintenanceBypassValid(
      bypassToken,
      activeMaintenance.id,
      activeMaintenance.accessCode,
      activeMaintenance.bypassId
    );

    if (isBypassed && isMaintenancePage) {
      // L'accès est déjà déverrouillé pour cette maintenance : rediriger vers
      // l'application au lieu de réafficher la page de maintenance.
      const redirectResponse = NextResponse.redirect(
        new URL(`${base}/`, request.url)
      );
      redirectResponse.headers.set("Cache-Control", "no-store, private");
      return withCsp(redirectResponse);
    }

    // Si la maintenance est active, non bypassée et que la route n'est pas exemptée :
    if (!isBypassed && !estExempteDeMaintenance(pathname, base)) {
      if (pathname.startsWith("/api/")) {
        const retryAfterSeconds = Math.max(
          0,
          Math.ceil(
            (new Date(activeMaintenance.endAt).getTime() - Date.now()) / 1000
          )
        );
        return withCsp(
          NextResponse.json(
            {
              code: "service_unavailable",
              maintenance: {
                description: activeMaintenance.description,
                endAt: activeMaintenance.endAt,
                name: activeMaintenance.name,
                startAt: activeMaintenance.startAt,
              },
              message: MESSAGE_MAINTENANCE_API,
              status: 503,
            },
            {
              headers: {
                "Retry-After": String(retryAfterSeconds),
              },
              status: 503,
            }
          )
        );
      }

      // Toute tentative de navigation vers n'importe quelle URL est redirigée vers /maintenance
      // (sans mise en cache afin d'éviter toute boucle après la fin de maintenance).
      if (!isMaintenancePage) {
        const redirectResponse = NextResponse.redirect(
          new URL(`${base}/maintenance`, request.url)
        );
        redirectResponse.headers.set("Cache-Control", "no-store, private");
        return withCsp(redirectResponse);
      }
    }
  } else if (isMaintenancePage) {
    // Si aucune maintenance n'est en cours et que l'utilisateur tente d'aller sur /maintenance,
    // on le redirige vers l'accueil sans mise en cache de la redirection.
    const redirectResponse = NextResponse.redirect(
      new URL(`${base}/`, request.url)
    );
    redirectResponse.headers.set("Cache-Control", "no-store, private");
    return withCsp(redirectResponse);
  }

  // La page de maintenance est exemptée du blocage ci-dessus : une fois atteinte
  // pendant une maintenance active, elle doit être rendue SANS traverser la garde
  // d'authentification. Sinon un visiteur non connecté est redirigé vers
  // /site?connexion=1 (non exempté), qui le renvoie aussitôt vers /maintenance —
  // une boucle de redirections (« vous a redirigé à de trop nombreuses reprises »).
  if (isMaintenancePage) {
    return continueWithCsp();
  }

  if (pathname === "/changelog") {
    return continueWithCsp();
  }

  // Page partagée, conversation publique ou playlist Music partagée :
  // lisibles sans session uniquement sur `/p/<jeton>`, `/c/<jeton>` ou `/music/share/<jeton>`.
  if (
    estPagePublique(pathname, base) ||
    estChatPublic(pathname, base) ||
    estMusiquePublique(pathname, base)
  ) {
    return continueWithCsp();
  }

  // Le site officiel et portail vitrine (/site) est public.
  if (pathname === "/site" || pathname.startsWith("/site/")) {
    return continueWithCsp();
  }

  // Rapports de violation CSP. La route est publique par nature — un rapport
  // arrive souvent après une redirection ou une expiration de session, et il ne
  // contient aucune donnée de l'utilisateur. La lui refuser produirait des
  // rapports muets, donc un mode d'observation qui n'observe rien.
  if (
    pathname === "/api/security/csp-report" ||
    pathname === "/api/security/csp-report/"
  ) {
    return continueWithCsp();
  }

  // Routes API autonomes : elles portent leur propre mécanisme d'authentification
  // (CRON_SECRET par en-tête pour les crons, Bearer API Key pour l'API publique
  // d'agents, ou sont publiques par conception comme la consultation de skills partagés).
  // Elles ne requièrent pas de cookie de session navigateur. La liste et la
  // normalisation du basePath vivent dans lib/security/proxy-policy.ts, module pur
  // dont la frontière d'authentification est testable sans runtime Next.
  if (estRouteApiAutonome(pathname, process.env.NEXT_PUBLIC_BASE_PATH ?? "")) {
    return continueWithCsp();
  }

  // Routes publiques autorisées
  // Exact ou sous-chemin réel : `/login` et `/login/verify` oui,
  // `/login-admin` non.
  const isAuthRoute =
    estSousChemin(pathname, "/login") || estSousChemin(pathname, "/register");

  // Bypass limité aux assets réellement statiques, identifiés par leur
  // RÉPERTOIRE de publication — jamais par l'extension du chemin. L'ancienne
  // règle exemptait tout chemin hors `/api/` finissant par `.png` : une route
  // dynamique comme `/chat/mon-id.png` traversait le proxy sans session.
  const isStaticRoute =
    estCheminStatiquePublic(pathname) || pathname === "/api/app-version";

  if (isStaticRoute) {
    return continueWithCsp();
  }

  const rawToken = MAI_SESSION_COOKIE_NAMES.map(
    (name) => request.cookies.get(name)?.value
  ).find((value) => Boolean(value));
  // La PRÉSENCE du cookie ne suffit pas : un jeton expiré n'est pas une
  // session. Le traiter comme absent rend /login accessible et fait répondre
  // 401 les API, au lieu de laisser entrer dans une application où plus rien
  // ne fonctionne et d'où l'on ne peut pas sortir.
  // Double contrôle : structure + expiration, PUIS signature HS256. Un jeton
  // forgé avec un `exp` futur était accepté par le seul contrôle structurel.
  const liveToken = isLiveSessionToken(rawToken) ? rawToken : null;
  const token =
    liveToken && (await isSignedSessionToken(liveToken)) ? liveToken : null;
  const isApiRoute = pathname.startsWith("/api/");

  // 1. Utilisateur non authentifié tentant d'accéder à une route privée
  if (!token) {
    if (isAuthRoute) {
      return continueWithCsp();
    }
    // Mode Aperçu Dev local (boucle locale stricte, jamais en prod/CI/tests/conteneur) :
    // laisse accéder à toutes les pages et API sans connexion pour tester les visuels.
    if (
      isDevPreviewEnabled() &&
      isAllowedDevPreviewRequest({
        headers: request.headers,
        hostname: request.nextUrl.hostname,
      })
    ) {
      return continueWithCsp();
    }
    // Les API doivent répondre 401 JSON (enveloppe d'erreur unifiée), pas un
    // redirect HTML
    if (isApiRoute) {
      return withCsp(
        NextResponse.json(
          {
            code: "auth_required",
            message: DEFAULT_MESSAGES_FR.auth_required,
            status: API_ERROR_STATUS.auth_required,
          },
          { status: API_ERROR_STATUS.auth_required }
        )
      );
    }
    // Le visiteur découvre le site public ; l'invitation garde le retour après connexion.
    const nextUrl = request.nextUrl.clone();
    const redirectTarget = `${nextUrl.pathname}${nextUrl.search}`;
    return withCsp(
      NextResponse.redirect(
        new URL(
          `${base}/site?connexion=1&redirectUrl=${encodeURIComponent(redirectTarget)}`,
          request.url
        )
      )
    );
  }

  // 2. Utilisateur déjà authentifié tentant d'aller sur /login ou /register
  if (token && isAuthRoute) {
    return withCsp(NextResponse.redirect(new URL(`${base}/`, request.url)));
  }

  return continueWithCsp();
}

export const config = {
  matcher: [
    "/",
    "/chat/:id*",
    "/settings",
    "/library",
    "/api/:path*",
    "/login",
    "/register",
    // Aucune exemption par EXTENSION : une route applicative nommée
    // `/chat/mon-id.png` doit traverser le proxy comme n'importe quelle page
    // privée. Seuls les répertoires d'assets déclarés sont exclus.
    "/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|logo\\.png|may\\.png|music\\.png|download\\.png|apple\\.png|windows\\.png|android\\.png|linux\\.png|manifest\\.webmanifest|sw\\.js|theme-init\\.js|preview\\.mp4|coder/logo\\.png|vibe/logo\\.png|music/covers/|music/[^/]+\\.mp3$|site/(?:[^/]+\\.(?:ico|png|jpg|JPG|jpeg|webp|svg)|(?:devices|mai-[^/]+|news|sounds)/)|quizzly/[^/]+\\.(?:gif|webp)$|sitemap\\.xml|robots\\.txt|models/|images/|icons/|plugins/|voice/|workers/|demo-assets/|may/avatar-(?:32|64|192|512)\\.(?:png|webp)$|may/may-(?:contente|coucou|idee|pc|recherche)\\.gif$).*)",
  ],
};
