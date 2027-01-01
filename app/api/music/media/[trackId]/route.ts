import { logError } from "@/lib/api/error-response";
import { requireUser } from "@/lib/auth/require-user";
import { findLocalMusicTrackBySentinel } from "@/lib/music/local-catalog";
import { serveLocalMusicMedia } from "@/lib/music/local-media";
import { proxySafeHttpsMedia } from "@/lib/music/media-proxy";
import { getMusicTrackMediaSources } from "@/lib/music/queries";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/music/media/[trackId]?kind=audio|cover|gif&share=<token>
 * Proxy média same-origin respectant la CSP stricte (`media-src 'self'` et
 * `img-src 'self'`). Priorise les fichiers MP3 locaux (`public/music/`) et
 * leurs pochettes `APIC` intégrées avant tout relais HTTPS anti-SSRF.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ trackId: string }> }
) {
  const { trackId } = await context.params;
  if (!UUID_REGEX.test(trackId)) {
    return new Response("Identifiant de piste invalide.", { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const rawKind = searchParams.get("kind");
  const kind: "audio" | "cover" | "gif" =
    rawKind === "cover" ? "cover" : rawKind === "gif" ? "gif" : "audio";
  const shareToken = searchParams.get("share")?.trim() || null;

  try {
    const auth = await requireUser();
    const sources = await getMusicTrackMediaSources({
      isAuthenticated: Boolean(auth),
      shareToken,
      trackId,
    });

    if (!sources) {
      return new Response("Média introuvable ou accès non autorisé.", {
        status: auth ? 404 : 401,
      });
    }

    const targetUrl =
      kind === "gif"
        ? sources.coverGifUrl
        : kind === "cover"
          ? sources.coverImageUrl
          : sources.audioUrl;
    if (!targetUrl) {
      return new Response("Pochette absente pour cette piste.", {
        status: 404,
      });
    }

    if (kind !== "gif") {
      const localEntry = findLocalMusicTrackBySentinel(targetUrl);
      if (localEntry) {
        const disableCdnRedirect =
          process.env.MAI_MUSIC_DISABLE_CDN_REDIRECT === "1";
        const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
        // Déporte le transfert des fichiers statiques MP3 et pochettes extraites
        // sur le CDN same-origin (`public/music/`) afin d'éviter de streamer
        // des Mo via le CPU serverless Fluid Compute.
        if (!disableCdnRedirect && kind === "audio") {
          const cdnUrl = `${basePath}/music/${encodeURIComponent(localEntry.fileName)}`;
          return new Response(null, {
            headers: {
              "Cache-Control": "private, max-age=3600",
              Location: cdnUrl,
            },
            status: 307,
          });
        }
        if (
          !disableCdnRedirect &&
          kind === "cover" &&
          localEntry.extractedCoverFileName
        ) {
          const cdnUrl = `${basePath}/music/covers/${encodeURIComponent(localEntry.extractedCoverFileName)}`;
          return new Response(null, {
            headers: {
              "Cache-Control":
                "public, max-age=86400, stale-while-revalidate=3600",
              Location: cdnUrl,
            },
            status: 307,
          });
        }
        const localResponse = serveLocalMusicMedia({
          entry: localEntry,
          kind,
          rangeHeader: request.headers.get("range"),
        });
        if (kind === "cover" && localResponse.status === 404) {
          return new Response(null, {
            headers: {
              "Cache-Control": "public, max-age=3600",
              Location: `${basePath}/music.png`,
            },
            status: 307,
          });
        }
        return localResponse;
      }
    }

    return await proxySafeHttpsMedia({
      kind,
      rangeHeader: request.headers.get("range"),
      rawUrl: targetUrl,
      signal: request.signal,
    });
  } catch (error) {
    logError("GET /api/music/media/[trackId]", error);
    return new Response("Impossible de relayer le média demandé.", {
      status: 502,
    });
  }
}
