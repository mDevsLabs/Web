import "server-only";

import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  type LocalMusicTrackEntry,
  readLocalMusicCover,
} from "./local-catalog";

/**
 * Sert les fichiers MP3 locaux (`public/music/`) et leurs pochettes `APIC`
 * extraites côté serveur, avec support complet `Range` / `206 Partial Content`.
 */

function parseSingleByteRange(
  rangeHeader: string,
  totalSize: number
): { end: number; start: number } | "invalid" | null {
  const trimmed = rangeHeader.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) {
    return null;
  }
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return "invalid";
  }

  if (!rawStart) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return "invalid";
    }
    const start = Math.max(0, totalSize - suffixLength);
    return { end: totalSize - 1, start };
  }

  const start = Number.parseInt(rawStart, 10);
  const end = rawEnd ? Number.parseInt(rawEnd, 10) : totalSize - 1;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return "invalid";
  }

  return { end: Math.min(end, totalSize - 1), start };
}

export function serveLocalMusicMedia(params: {
  entry: LocalMusicTrackEntry;
  kind: "audio" | "cover";
  rangeHeader?: string | null;
}): Response {
  const { entry, kind, rangeHeader } = params;

  if (kind === "cover") {
    const cover = readLocalMusicCover(entry);
    if (!cover) {
      return new Response("Pochette absente pour cette piste.", {
        status: 404,
      });
    }
    return new Response(new Uint8Array(cover.data), {
      headers: {
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=3600",
        "Content-Length": String(cover.data.length),
        "Content-Type": cover.mimeType,
        "X-Content-Type-Options": "nosniff",
      },
      status: 200,
    });
  }

  const totalSize = entry.fileSize;
  const parsedRange = rangeHeader
    ? parseSingleByteRange(rangeHeader, totalSize)
    : null;

  if (parsedRange === "invalid") {
    return new Response("Plage audio invalide.", {
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${totalSize}`,
      },
      status: 416,
    });
  }

  if (parsedRange) {
    const chunkSize = parsedRange.end - parsedRange.start + 1;
    const nodeStream = createReadStream(entry.filePath, {
      end: parsedRange.end,
      start: parsedRange.start,
    });
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
    return new Response(webStream, {
      headers: {
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=3600",
        "Content-Length": String(chunkSize),
        "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
        "Content-Type": "audio/mpeg",
        "X-Content-Type-Options": "nosniff",
      },
      status: 206,
    });
  }

  const nodeStream = createReadStream(entry.filePath);
  const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
  return new Response(webStream, {
    headers: {
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600",
      "Content-Length": String(totalSize),
      "Content-Type": "audio/mpeg",
      "X-Content-Type-Options": "nosniff",
    },
    status: 200,
  });
}
