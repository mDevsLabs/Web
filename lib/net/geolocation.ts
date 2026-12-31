import { type Geo, geolocation } from "@vercel/functions";

/**
 * Résout la géolocalisation de la requête de manière portable :
 * - sur Cloudflare Workers : lit d'abord les métadonnées `request.cf` ou les
 *   en-têtes `cf-ip*` (zéro dépendance Vercel) ;
 * - sur Netlify : décode l'en-tête base64 `x-nf-geo` injecté par la bordure ;
 * - sinon : utilise `geolocation(request)` de `@vercel/functions`.
 */
type CloudflareRequestGeo = {
  city?: string;
  country?: string;
  latitude?: string;
  longitude?: string;
};

type NetlifyHeaderGeo = {
  city?: unknown;
  country?: { code?: unknown } | unknown;
  latitude?: unknown;
  longitude?: unknown;
};

type RequestWithCf = Request & {
  cf?: CloudflareRequestGeo;
};

function readHeader(headers: Headers, name: string): string | undefined {
  const value = headers.get(name)?.trim();
  return value ? value : undefined;
}

function asGeoString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function parseNetlifyGeoHeader(headers: Headers): Geo | null {
  const encoded = readHeader(headers, "x-nf-geo");
  if (!encoded) {
    return null;
  }
  try {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as NetlifyHeaderGeo | null;
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const city = asGeoString(parsed.city);
    const country =
      typeof parsed.country === "object" && parsed.country !== null
        ? asGeoString((parsed.country as { code?: unknown }).code)
        : asGeoString(parsed.country);
    const latitude = asGeoString(parsed.latitude);
    const longitude = asGeoString(parsed.longitude);
    if (!(city || country || latitude || longitude)) {
      return null;
    }
    return {
      city,
      country,
      latitude,
      longitude,
    };
  } catch {
    return null;
  }
}

export function resolveRequestGeolocation(request: Request): Geo {
  const cf = (request as RequestWithCf).cf;
  const city = cf?.city || readHeader(request.headers, "cf-ipcity");
  const country = cf?.country || readHeader(request.headers, "cf-ipcountry");
  const latitude = cf?.latitude || readHeader(request.headers, "cf-iplatitude");
  const longitude =
    cf?.longitude || readHeader(request.headers, "cf-iplongitude");

  if (city || country || latitude || longitude) {
    return {
      city,
      country,
      latitude,
      longitude,
    };
  }

  const netlifyGeo = parseNetlifyGeoHeader(request.headers);
  if (netlifyGeo) {
    return netlifyGeo;
  }

  return geolocation(request);
}
