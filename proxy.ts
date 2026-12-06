import { type NextRequest, NextResponse } from "next/server";
import { API_ERROR_STATUS } from "./lib/api/error-codes";
import { DEFAULT_MESSAGES_FR } from "./lib/api/error-messages";
import { isLiveSessionToken } from "./lib/auth/token-liveness";
import {
  MAI_MAINTENANCE_BYPASS_COOKIE,
  MAI_SESSION_COOKIE,
} from "./lib/constants";
import {
  isAllowedDevPreviewHost,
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
import { estRouteApiAutonome } from "./lib/security/proxy-policy";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

  if (pathname.startsWith("/ping")) {
    return new Response("pong", { status: 200 });
  }

  // Exemptions avant toute lecture de maintenance (NEON) :
  // /ping, script client BotID, routes CRON, /api/app-version, /api/health
  // et assets statiques visuels. Ainsi un appel anonyme ou un cron refusé
  // ne réveille jamais Postgres avant que la route ne vérifie son secret.
  if (estExempteLectureMaintenance(pathname, base)) {
    return NextResponse.next();
  }

  // Robot déjà classifié par BotID en bordure Vercel : refus immédiat sans
  // consulter la maintenance ni réveiller Neon.
  if (
    process.env.VERCEL === "1" &&
    request.headers.get("x-is-human") === "false"
  ) {
    return NextResponse.json(
      {
        code: "access_denied",
        message: DEFAULT_MESSAGES_FR.access_denied,
        status: API_ERROR_STATUS.access_denied,
      },
      { status: API_ERROR_STATUS.access_denied }
    );
  }

  // ─────────────────────────────────────────────
  // 🔒 VÉRIFICATION DE LA PÉRIODE DE MAINTENANCE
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
      activeMaintenance.accessCode
    );

    // Si la maintenance est active, non bypassée et que la route n'est pas exemptée :
    if (!isBypassed && !estExempteDeMaintenance(pathname, base)) {
      if (pathname.startsWith("/api/")) {
        const retryAfterSeconds = Math.max(
          0,
          Math.ceil(
            (new Date(activeMaintenance.endAt).getTime() - Date.now()) / 1000
          )
        );
        return NextResponse.json(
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
        );
      }

      // Toute tentative de navigation vers n'importe quelle URL est redirigée vers /maintenance
      return NextResponse.redirect(new URL(`${base}/maintenance`, request.url));
    }
  } else if (isMaintenancePage) {
    // Si aucune maintenance n'est en cours et que l'utilisateur tente d'aller sur /maintenance,
    // on le redirige vers l'accueil.
    return NextResponse.redirect(new URL(`${base}/`, request.url));
  }

  // La page de maintenance est exemptée du blocage ci-dessus : une fois atteinte
  // pendant une maintenance active, elle doit être rendue SANS traverser la garde
  // d'authentification. Sinon un visiteur non connecté est redirigé vers
  // /site?connexion=1 (non exempté), qui le renvoie aussitôt vers /maintenance —
  // une boucle de redirections (« vous a redirigé à de trop nombreuses reprises »).
  if (isMaintenancePage) {
    return NextResponse.next();
  }

  if (pathname === "/changelog") {
    return NextResponse.next();
  }

  // Le site officiel et portail vitrine (/site) est public par défaut.
  // Seul l'espace de gestion de compte (/site/account) exige une authentification.
  if (
    pathname === "/site" ||
    (pathname.startsWith("/site/") && !pathname.startsWith("/site/account"))
  ) {
    return NextResponse.next();
  }

  // Rapports de violation CSP. La route est publique par nature — un rapport
  // arrive souvent après une redirection ou une expiration de session, et il ne
  // contient aucune donnée de l'utilisateur. La lui refuser produirait des
  // rapports muets, donc un mode d'observation qui n'observe rien.
  if (pathname.startsWith("/api/security/csp-report")) {
    return NextResponse.next();
  }

  // Routes API autonomes : elles portent leur propre mécanisme d'authentification
  // (CRON_SECRET par en-tête pour les crons, Bearer API Key pour l'API publique
  // d'agents, ou sont publiques par conception comme la consultation de skills partagés).
  // Elles ne requièrent pas de cookie de session navigateur. La liste et la
  // normalisation du basePath vivent dans lib/security/proxy-policy.ts, module pur
  // dont la frontière d'authentification est testable sans runtime Next.
  if (estRouteApiAutonome(pathname, process.env.NEXT_PUBLIC_BASE_PATH ?? "")) {
    return NextResponse.next();
  }

  // Routes publiques autorisées
  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/register");
  // Bypass strictement limité aux assets statiques réels.
  // (La garde `!pathname.startsWith("/api/")` empêche tout contournement d'API
  // via une extension d'image fictive).
  const isStaticAsset =
    !pathname.startsWith("/api/") &&
    /\.(?:png|jpg|jpeg|gif|webp|svg|ico|mp3|mp4|webm|woff2?|ttf|eot)$/i.test(
      pathname
    );

  const isStaticRoute =
    isStaticAsset ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    // Artefacts du jeu Blackline : le bundle et ses chunks. Ce sont des
    // fichiers STATIQUES, servis avec un cache long : les faire passer par
    // la vérification de session les rendrait dépendants de l'expiration du
    // cookie — un jeu déjà téléchargé deviendrait inutilisable.
    pathname.startsWith("/blackline/assets/") ||
    pathname.startsWith("/blackline/fonts/") ||
    pathname === "/api/app-version" ||
    pathname === "/favicon.ico" ||
    pathname === "/favicon.png" ||
    pathname === "/logo.png" ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/demo-assets/") ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt";

  if (isStaticRoute) {
    return NextResponse.next();
  }

  const rawToken = request.cookies.get(MAI_SESSION_COOKIE)?.value;
  // La PRÉSENCE du cookie ne suffit pas : un jeton expiré n'est pas une
  // session. Le traiter comme absent rend /login accessible et fait répondre
  // 401 les API, au lieu de laisser entrer dans une application où plus rien
  // ne fonctionne et d'où l'on ne peut pas sortir.
  const token = isLiveSessionToken(rawToken) ? rawToken : null;
  const isApiRoute = pathname.startsWith("/api/");

  // 1. Utilisateur non authentifié tentant d'accéder à une route privée
  if (!token) {
    if (isAuthRoute) {
      return NextResponse.next();
    }
    // Mode Aperçu Dev local (localhost uniquement, jamais en prod/CI/tests) :
    // laisse accéder à toutes les pages et API sans connexion pour tester les visuels.
    if (
      isDevPreviewEnabled() &&
      isAllowedDevPreviewHost(request.nextUrl.hostname)
    ) {
      return NextResponse.next();
    }
    // Les API doivent répondre 401 JSON (enveloppe d'erreur unifiée), pas un
    // redirect HTML
    if (isApiRoute) {
      return NextResponse.json(
        {
          code: "auth_required",
          message: DEFAULT_MESSAGES_FR.auth_required,
          status: API_ERROR_STATUS.auth_required,
        },
        { status: API_ERROR_STATUS.auth_required }
      );
    }
    // Le visiteur découvre le site public ; l'invitation garde le retour après connexion.
    const nextUrl = request.nextUrl.clone();
    const redirectTarget = `${nextUrl.pathname}${nextUrl.search}`;
    return NextResponse.redirect(
      new URL(
        `${base}/site?connexion=1&redirectUrl=${encodeURIComponent(redirectTarget)}`,
        request.url
      )
    );
  }

  // 2. Utilisateur déjà authentifié tentant d'aller sur /login ou /register
  if (token && isAuthRoute) {
    return NextResponse.redirect(new URL(`${base}/`, request.url));
  }

  return NextResponse.next();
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
    "/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|logo\\.png|preview\\.png|sitemap\\.xml|robots\\.txt|models/|blackline/|images/|icons/|demo-assets/|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|mp3|mp4|webm|woff2?|ttf|eot)$).*)",
  ],
};
