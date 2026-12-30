import { type Geo, geolocation } from "@vercel/functions";

/**
 * Résout la géolocalisation de la requête de manière portable :
 * - sur Cloudflare Workers : lit d'abord les métadonnées `request.cf` ou les
 *   en-têtes `cf-ip*` (zéro dépendance Vercel) ;
 * - sinon : utilise `geolocation(request)` de `@vercel/functions`.
 */
type CloudflareRequestGeo = {
  city?: string;
  country?: string;
  latitude?: string;
  longitude?: string;
};

type RequestWithCf = Request & {
  cf?: CloudflareRequestGeo;
};

function readHeader(headers: Headers, name: string): string | undefined {
  const value = headers.get(name)?.trim();
  return value ? value : undefined;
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

  return geolocation(request);
}
