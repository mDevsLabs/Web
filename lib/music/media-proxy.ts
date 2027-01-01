import "server-only";

import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { Readable, Transform } from "node:stream";
import { resolveRedirectTarget, validateAndResolveUrl } from "@/lib/web/ssrf";

/**
 * Proxy média sécurisé pour mAI Music :
 * - Autorise uniquement les URLs HTTPS publiques (blocage SSRF complet IP
 *   privées/loopback/métadonnées + épinglage DNS + suivi manuel des redirections).
 * - Relaie le streaming binaire avec support `Range` / `206 Partial Content`
 *   pour la lecture fluide des fichiers `.mp3` dans `<audio>`.
 * - Vérifie strictement le `Content-Type` (`audio/*` ou `image/*`) et borne la
 *   taille des pochettes.
 */

const MAX_REDIRECTS = 3;
const MAX_COVER_BYTES = 6 * 1024 * 1024;
const MAX_GIF_BYTES = 12 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 20_000;

/**
 * Coupe immédiatement le flux réseau si l'amont dépasse `maxBytes` (y compris
 * en `Transfer-Encoding: chunked` sans `Content-Length` ou avec en-tête falsifié).
 */
export function createByteLimitedStream(
  source: Readable,
  maxBytes: number
): Readable {
  let received = 0;
  const limiter = new Transform({
    transform(chunk, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      received += buf.byteLength;
      if (received > maxBytes) {
        source.destroy();
        callback(new Error("Taille maximale du flux média dépassée."));
        return;
      }
      callback(null, buf);
    },
  });
  source.on("error", (err) => limiter.destroy(err));
  source.pipe(limiter);
  return limiter;
}

export function isAllowedAudioContentType(contentType: string): boolean {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    mime.startsWith("audio/") ||
    mime === "application/octet-stream" ||
    mime === "binary/octet-stream"
  );
}

export function isAllowedImageContentType(contentType: string): boolean {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    mime === "image/avif" ||
    mime === "image/gif"
  );
}

export function isAllowedGifContentType(contentType: string): boolean {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return mime === "image/gif" || mime === "image/webp";
}

export function validateHttpsMediaUrl(rawUrl: string):
  | {
      ok: true;
      url: URL;
    }
  | {
      ok: false;
      reason: string;
    } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "URL média invalide." };
  }
  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "Seules les URLs HTTPS sont autorisées pour mAI Music.",
    };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: "Les identifiants embarqués dans l'URL ne sont pas autorisés.",
    };
  }
  return { ok: true, url: parsed };
}

async function defaultResolver(hostname: string): Promise<string[]> {
  const results = await dnsLookup(hostname, { all: true });
  return results.map((entry) => entry.address);
}

export async function proxySafeHttpsMedia(params: {
  rawUrl: string;
  kind: "audio" | "cover" | "gif";
  rangeHeader?: string | null;
  signal?: AbortSignal;
}): Promise<Response> {
  const initialCheck = validateHttpsMediaUrl(params.rawUrl);
  if (!initialCheck.ok) {
    return new Response(initialCheck.reason, { status: 400 });
  }

  let currentUrl = initialCheck.url.href;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const resolved = await validateAndResolveUrl(currentUrl, {
      resolver: defaultResolver,
    });
    if (resolved.error !== undefined) {
      return new Response("Hôte média refusé par sécurité.", { status: 403 });
    }

    const { addresses, url: targetUrl } = resolved.host;
    if (targetUrl.protocol !== "https:") {
      return new Response("Seules les URLs HTTPS sont autorisées.", {
        status: 403,
      });
    }
    const pinnedAddress = addresses[0];
    const family = pinnedAddress.includes(":") ? 6 : 4;

    const upstreamResult = await new Promise<
      | {
          ok: true;
          status: number;
          headers: Record<string, string | string[] | undefined>;
          stream: Readable;
        }
      | { ok: false; error: string }
    >((resolve) => {
      const reqHeaders: Record<string, string> = {
        Accept: params.kind === "audio" ? "audio/*,*/*;q=0.8" : "image/*",
        "User-Agent": "mAI-Music/1.0",
      };
      if (
        params.kind === "audio" &&
        params.rangeHeader &&
        /^bytes=\d*-\d*$/.test(params.rangeHeader.trim())
      ) {
        reqHeaders.Range = params.rangeHeader.trim();
      }

      const req = httpsRequest(
        {
          headers: reqHeaders,
          host: targetUrl.hostname,
          lookup: (_host, _opts, cb) => {
            cb(null, pinnedAddress, family);
          },
          method: "GET",
          path: `${targetUrl.pathname}${targetUrl.search}`,
          port: targetUrl.port ? Number(targetUrl.port) : 443,
          servername: targetUrl.hostname,
          timeout: UPSTREAM_TIMEOUT_MS,
        },
        (res) => {
          resolve({
            headers: res.headers,
            ok: true,
            status: res.statusCode ?? 502,
            stream: res,
          });
        }
      );

      req.on("timeout", () => {
        req.destroy(new Error("Délai dépassé"));
      });
      req.on("error", (err) => {
        resolve({ error: err.message, ok: false });
      });

      if (params.signal) {
        if (params.signal.aborted) {
          req.destroy();
          resolve({ error: "Requête annulée", ok: false });
          return;
        }
        params.signal.addEventListener("abort", () => req.destroy(), {
          once: true,
        });
      }
      req.end();
    });

    if (!upstreamResult.ok) {
      return new Response("Source média temporairement indisponible.", {
        status: 502,
      });
    }

    if (
      upstreamResult.status >= 300 &&
      upstreamResult.status < 400 &&
      typeof upstreamResult.headers.location === "string"
    ) {
      upstreamResult.stream.destroy();
      const nextTarget = resolveRedirectTarget(
        upstreamResult.headers.location,
        currentUrl
      );
      if (nextTarget?.protocol !== "https:") {
        return new Response("Redirection média refusée.", { status: 403 });
      }
      currentUrl = nextTarget.href;
      continue;
    }

    if (upstreamResult.status !== 200 && upstreamResult.status !== 206) {
      upstreamResult.stream.destroy();
      return new Response("Média introuvable sur la source distante.", {
        status: upstreamResult.status === 404 ? 404 : 502,
      });
    }

    const rawContentType =
      typeof upstreamResult.headers["content-type"] === "string"
        ? upstreamResult.headers["content-type"]
        : "";
    const contentTypeValid =
      params.kind === "audio"
        ? isAllowedAudioContentType(rawContentType)
        : params.kind === "gif"
          ? isAllowedGifContentType(rawContentType)
          : isAllowedImageContentType(rawContentType);
    if (!contentTypeValid) {
      upstreamResult.stream.destroy();
      return new Response("Type MIME média non autorisé.", { status: 415 });
    }

    const contentLengthHeader =
      typeof upstreamResult.headers["content-length"] === "string"
        ? upstreamResult.headers["content-length"]
        : null;
    const maxBytes =
      params.kind === "gif"
        ? MAX_GIF_BYTES
        : params.kind === "cover"
          ? MAX_COVER_BYTES
          : null;
    if (
      maxBytes !== null &&
      contentLengthHeader &&
      Number(contentLengthHeader) > maxBytes
    ) {
      upstreamResult.stream.destroy();
      return new Response("Image pochette trop volumineuse.", { status: 413 });
    }

    const outHeaders = new Headers({
      "Cache-Control":
        params.kind === "cover" || params.kind === "gif"
          ? "public, max-age=86400, stale-while-revalidate=3600"
          : "public, max-age=3600",
      "Content-Type":
        params.kind === "audio" &&
        (rawContentType.startsWith("application/octet-stream") ||
          !rawContentType)
          ? "audio/mpeg"
          : rawContentType,
      "X-Content-Type-Options": "nosniff",
    });

    if (contentLengthHeader) {
      outHeaders.set("Content-Length", contentLengthHeader);
    }
    if (params.kind === "audio") {
      outHeaders.set(
        "Accept-Ranges",
        typeof upstreamResult.headers["accept-ranges"] === "string"
          ? upstreamResult.headers["accept-ranges"]
          : "bytes"
      );
      if (typeof upstreamResult.headers["content-range"] === "string") {
        outHeaders.set(
          "Content-Range",
          upstreamResult.headers["content-range"]
        );
      }
    }

    const boundedNodeStream =
      maxBytes === null
        ? upstreamResult.stream
        : createByteLimitedStream(upstreamResult.stream, maxBytes);
    const webStream = Readable.toWeb(
      boundedNodeStream
    ) as unknown as ReadableStream;
    return new Response(webStream, {
      headers: outHeaders,
      status: upstreamResult.status,
    });
  }

  return new Response("Trop de redirections sur la source média.", {
    status: 502,
  });
}
