/**
 * Validation pure de l'origine des requêtes mutantes (CSRF).
 *
 * Module volontairement sans `server-only` afin de pouvoir être importé aussi
 * bien par `proxy.ts`, par `lib/security/origine-confiance.ts` que par les
 * tests unitaires.
 *
 * Règle stricte pour une MUTATION (PUT/POST/PATCH/DELETE) :
 *  • `sec-fetch-site` `cross-site` ou `same-site` -> refus ;
 *  • `sec-fetch-site`, s'il est présent, doit valoir `same-origin` ou `none` ;
 *  • `Origin`, s'il est présent, doit être EXACTEMENT l'origine effective de
 *    la requête (`X-Forwarded-Host` / `Host` + `X-Forwarded-Proto` sans
 *    rétrogradation `https:` -> `http:`, avec repli sur `request.url`) ;
 *  • `Origin` ou hôte invalide -> refus (fail-closed) ;
 *  • `Origin` absent -> refus pour une mutation (les navigateurs envoient
 *    toujours `Origin` sur PUT/POST/PATCH/DELETE) ; on n'autorise qu'un
 *    `sec-fetch-site: same-origin|none` explicite.
 */

const SITES_AUTORISES = new Set(["same-origin", "none"]);

/** Caractères interdits dans un en-tête `Host` ou `X-Forwarded-Host`. */
const CARACTERES_HOTE_INTERDITS = /[\s/@\\?#]/;

function extraireDernierMaillon(
  headerValue: string | null | undefined
): string | null {
  if (!headerValue) {
    return null;
  }
  const hops = headerValue
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return hops.at(-1) ?? null;
}

function normaliserProtocole(
  baseProtocol: string,
  forwardedProto: string | null | undefined
): "http:" | "https:" | null {
  if (baseProtocol !== "http:" && baseProtocol !== "https:") {
    return null;
  }
  // Ne jamais rétrograder une requête déjà en HTTPS vers HTTP via un en-tête.
  if (baseProtocol === "https:") {
    return "https:";
  }
  const last = extraireDernierMaillon(forwardedProto)?.toLowerCase();
  if (!last) {
    return "http:";
  }
  const scheme = last.endsWith(":") ? last : `${last}:`;
  if (scheme === "https:") {
    return "https:";
  }
  if (scheme === "http:") {
    return "http:";
  }
  return null;
}

function parserOrigineHote(
  scheme: "http:" | "https:",
  rawHost: string
): string | null {
  const host = rawHost.trim();
  if (!host || CARACTERES_HOTE_INTERDITS.test(host)) {
    return null;
  }
  try {
    const parsed = new URL(`${scheme}//${host}`);
    if (
      parsed.protocol !== scheme ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Résout l'origine publique effective d'une requête à partir de son URL et de
 * ses en-têtes `X-Forwarded-Host`, `Host` et `X-Forwarded-Proto`.
 *
 * Dans Next.js (hors `trustHostHeader`), `request.url` porte l'hôte interne
 * d'écoute (`localhost:3000`, `0.0.0.0:3000`, `127.0.0.1:3000`, ou `http://`
 * derrière un reverse proxy TLS) alors que le navigateur émet `Origin` sur
 * l'hôte public réellement atteint (`Host` / `X-Forwarded-Host`).
 */
export function resoudreOrigineRequeteDepuisEntetes(params: {
  forwardedHost?: string | null;
  host?: string | null;
  protocol?: string | null;
  requestUrl: string;
}): string | null {
  let url: URL;
  try {
    url = new URL(params.requestUrl);
  } catch {
    return null;
  }

  const scheme = normaliserProtocole(url.protocol, params.protocol);
  if (!scheme) {
    return null;
  }

  const forwardedHost = extraireDernierMaillon(params.forwardedHost);
  if (params.forwardedHost?.trim()) {
    return forwardedHost ? parserOrigineHote(scheme, forwardedHost) : null;
  }

  const hostHeader = params.host?.trim();
  if (hostHeader) {
    return parserOrigineHote(scheme, hostHeader);
  }

  return parserOrigineHote(scheme, url.host);
}

/** Résout l'origine publique effective d'un objet `Request`. */
export function resoudreOrigineRequete(request: Request): string | null {
  return resoudreOrigineRequeteDepuisEntetes({
    forwardedHost: request.headers.get("x-forwarded-host"),
    host: request.headers.get("host"),
    protocol: request.headers.get("x-forwarded-proto"),
    requestUrl: request.url,
  });
}

export function origineConfiance(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");

  // `same-site` (sous-domaine) et `cross-site` ne sont PAS acceptés pour
  // muter : seul `same-origin` / `none` le sont.
  if (site && !SITES_AUTORISES.has(site)) {
    return false;
  }

  const origin = request.headers.get("origin");

  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      if (
        parsedOrigin.protocol !== "http:" &&
        parsedOrigin.protocol !== "https:"
      ) {
        return false;
      }
      const expectedOrigin = resoudreOrigineRequete(request);
      if (!expectedOrigin) {
        return false;
      }
      return parsedOrigin.origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  // `Origin` absent : autorisé UNIQUEMENT si la métadonnée dit explicitement
  // `same-origin` ou `none`. Un client non-navigateur reste bloqué (CSRF).
  return site !== null && SITES_AUTORISES.has(site);
}
