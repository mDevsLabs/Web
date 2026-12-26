import { createHash } from "node:crypto";

/**
 * Parseur binaire minimaliste et autonome pour les fichiers MP3 locaux :
 * - Extrait les métadonnées ID3v2.3 / ID3v2.4 (titre, album, genre, BPM,
 *   paroles `USLT` ou `TXXX:USLT` et pochette intégrée `APIC`).
 * - Calcule la durée réelle à partir des trames MPEG Layer III (avec prise en
 *   charge de l'en-tête Xing/Info et des fichiers CBR/VBR).
 * - Génère des UUID v5 déterministes à partir d'un `slug` pour conserver la
 *   compatibilité stricte avec les clés étrangères UUID et les validations Zod.
 *
 * Aucune dépendance externe ni `server-only` afin de rester réutilisable par
 * le serveur Next.js, les tests Vitest et le CLI `scripts/admin-music.ts`.
 */

const MAI_MUSIC_UUID_NAMESPACE = "7c8e9f1a-4b2d-5e6f-8a9b-0c1d2e3f4a5b";

const BITRATES_V1_L3 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
] as const;

const BITRATES_V2_L3 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
] as const;

const SAMPLE_RATES_V1 = [44_100, 48_000, 32_000, 0] as const;
const SAMPLE_RATES_V2 = [22_050, 24_000, 16_000, 0] as const;
const SAMPLE_RATES_V25 = [11_025, 12_000, 8000, 0] as const;

export type EmbeddedMp3Cover = {
  data: Buffer;
  mimeType: string;
};

export type ParsedMp3Metadata = {
  album: string | null;
  audioOffset: number;
  bpm: number | null;
  cover: EmbeddedMp3Cover | null;
  durationSeconds: number;
  genre: string | null;
  hasCover: boolean;
  coverMimeType: string | null;
  lyrics: string | null;
  title: string | null;
};

function uuidToBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replaceAll("-", ""), "hex");
}

/** Génère un UUID v5 (RFC 4122) déterministe à partir d'un slug de piste. */
export function deriveDeterministicMusicTrackId(slug: string): string {
  const nsBytes = uuidToBytes(MAI_MUSIC_UUID_NAMESPACE);
  const nameBytes = Buffer.from(`mai-music:local:${slug}`, "utf8");
  const hash = createHash("sha1").update(nsBytes).update(nameBytes).digest();

  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC 4122

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function readSyncsafeInt(bytes: Buffer, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

/** Retire les octets de désynchronisation ID3v2 (`0xFF 0x00` -> `0xFF`). */
function undoUnsynchronisation(input: Buffer): Buffer {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    out.push(input[i]);
    if (input[i] === 0xff && i + 1 < input.length && input[i + 1] === 0x00) {
      i += 1;
    }
  }
  return Buffer.from(out);
}

function decodeId3Text(encoding: number, payload: Buffer): string {
  let raw = payload;
  if (encoding === 0) {
    return raw.toString("latin1").replaceAll("\0", "").trim();
  }
  if (encoding === 3) {
    return raw.toString("utf8").replaceAll("\0", "").trim();
  }
  if (encoding === 2) {
    // UTF-16BE sans BOM : permutation des paires d'octets pour Buffer utf16le.
    const swapped = Buffer.alloc(raw.length - (raw.length % 2));
    for (let i = 0; i + 1 < raw.length; i += 2) {
      swapped[i] = raw[i + 1];
      swapped[i + 1] = raw[i];
    }
    return swapped.toString("utf16le").replaceAll("\0", "").trim();
  }
  if (encoding === 1) {
    // UTF-16 avec BOM (LE ou BE).
    if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
      raw = raw.subarray(2);
      const swapped = Buffer.alloc(raw.length - (raw.length % 2));
      for (let i = 0; i + 1 < raw.length; i += 2) {
        swapped[i] = raw[i + 1];
        swapped[i + 1] = raw[i];
      }
      return swapped.toString("utf16le").replaceAll("\0", "").trim();
    }
    if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
      raw = raw.subarray(2);
    }
    return raw.toString("utf16le").replaceAll("\0", "").trim();
  }
  return raw.toString("utf8").replaceAll("\0", "").trim();
}

function findTerminator(
  buffer: Buffer,
  start: number,
  isUtf16: boolean
): number {
  if (isUtf16) {
    for (let i = start; i + 1 < buffer.length; i += 2) {
      if (buffer[i] === 0x00 && buffer[i + 1] === 0x00) {
        return i;
      }
    }
    return -1;
  }
  return buffer.indexOf(0x00, start);
}

function detectImageMimeType(
  data: Buffer,
  declaredMime: string
): string | null {
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (
    data.length >= 6 &&
    (data.subarray(0, 6).toString("ascii") === "GIF87a" ||
      data.subarray(0, 6).toString("ascii") === "GIF89a")
  ) {
    return "image/gif";
  }

  const normalized = declaredMime.trim().toLowerCase();
  if (normalized === "image/jpg") {
    return "image/jpeg";
  }
  if (
    normalized === "image/jpeg" ||
    normalized === "image/png" ||
    normalized === "image/webp" ||
    normalized === "image/avif" ||
    normalized === "image/gif"
  ) {
    return normalized;
  }
  return null;
}

function parseApicFrame(body: Buffer): {
  cover: EmbeddedMp3Cover;
  pictureType: number;
} | null {
  if (body.length < 4) {
    return null;
  }
  const encoding = body[0];
  const mimeEnd = body.indexOf(0x00, 1);
  if (mimeEnd === -1 || mimeEnd + 2 > body.length) {
    return null;
  }
  const declaredMime = body.subarray(1, mimeEnd).toString("latin1");
  const pictureType = body[mimeEnd + 1];
  const descStart = mimeEnd + 2;
  const isUtf16 = encoding === 1 || encoding === 2;
  const descEnd = findTerminator(body, descStart, isUtf16);
  if (descEnd === -1) {
    return null;
  }
  const imgStart = descEnd + (isUtf16 ? 2 : 1);
  const data = Buffer.from(body.subarray(imgStart));
  if (data.length === 0) {
    return null;
  }
  const mimeType = detectImageMimeType(data, declaredMime);
  if (!mimeType) {
    return null;
  }
  return { cover: { data, mimeType }, pictureType };
}

function parseUsltOrTxxxLyrics(frameId: string, body: Buffer): string | null {
  if (body.length < 2) {
    return null;
  }
  const encoding = body[0];
  const isUtf16 = encoding === 1 || encoding === 2;

  if (frameId === "USLT") {
    const descStart = 4; // encoding (1) + language (3)
    if (descStart >= body.length) {
      return null;
    }
    const descEnd = findTerminator(body, descStart, isUtf16);
    if (descEnd === -1) {
      return null;
    }
    const textStart = descEnd + (isUtf16 ? 2 : 1);
    const value = decodeId3Text(encoding, body.subarray(textStart))
      .replace(/^\uFEFF/, "")
      .trim();
    return value || null;
  }

  if (frameId === "TXXX") {
    const descEnd = findTerminator(body, 1, isUtf16);
    if (descEnd === -1) {
      return null;
    }
    const desc = decodeId3Text(encoding, body.subarray(1, descEnd))
      .trim()
      .toUpperCase();
    if (desc !== "USLT" && desc !== "LYRICS") {
      return null;
    }
    const valueStart = descEnd + (isUtf16 ? 2 : 1);
    const value = decodeId3Text(encoding, body.subarray(valueStart))
      .replace(/^\uFEFF/, "")
      .trim();
    return value || null;
  }

  return null;
}

function parseMpegFrameHeader(
  buffer: Buffer,
  offset: number
): {
  frameLength: number;
  samplesPerFrame: number;
  sampleRate: number;
} | null {
  if (offset + 4 > buffer.length) {
    return null;
  }
  if (buffer[offset] !== 0xff || (buffer[offset + 1] & 0xe0) !== 0xe0) {
    return null;
  }
  const versionBits = (buffer[offset + 1] >> 3) & 0x03;
  const layerBits = (buffer[offset + 1] >> 1) & 0x03;
  const bitrateIdx = (buffer[offset + 2] >> 4) & 0x0f;
  const sampleRateIdx = (buffer[offset + 2] >> 2) & 0x03;
  const padding = (buffer[offset + 2] >> 1) & 0x01;

  // Version réservée, couche autre que Layer III, bitrate ou sample rate invalide.
  if (
    versionBits === 1 ||
    layerBits !== 1 ||
    bitrateIdx === 0 ||
    bitrateIdx === 15 ||
    sampleRateIdx === 3
  ) {
    return null;
  }

  if (versionBits === 3) {
    const bitrate = BITRATES_V1_L3[bitrateIdx];
    const sampleRate = SAMPLE_RATES_V1[sampleRateIdx];
    if (!bitrate || !sampleRate) return null;
    return {
      frameLength: Math.floor((144_000 * bitrate) / sampleRate) + padding,
      sampleRate,
      samplesPerFrame: 1152,
    };
  }

  const bitrate = BITRATES_V2_L3[bitrateIdx];
  const sampleRate =
    versionBits === 2
      ? SAMPLE_RATES_V2[sampleRateIdx]
      : SAMPLE_RATES_V25[sampleRateIdx];
  if (!bitrate || !sampleRate) return null;
  return {
    frameLength: Math.floor((72_000 * bitrate) / sampleRate) + padding,
    sampleRate,
    samplesPerFrame: 576,
  };
}

/** Calcule la durée entière en secondes à partir des trames MPEG Layer III. */
export function parseMp3DurationSeconds(
  buffer: Buffer,
  startOffset = 0
): number {
  const hasId3v1 =
    buffer.length >= 128 &&
    buffer
      .subarray(buffer.length - 128, buffer.length - 125)
      .toString("ascii") === "TAG";
  const endOffset = hasId3v1 ? buffer.length - 128 : buffer.length;

  let offset = Math.max(0, startOffset);
  let locked = false;
  let totalSeconds = 0;

  while (offset + 4 <= endOffset) {
    const header = parseMpegFrameHeader(buffer, offset);
    if (!header || header.frameLength <= 0) {
      offset += 1;
      continue;
    }

    if (!locked) {
      // Vérifie qu'une deuxième trame valide suit pour éviter un faux positif.
      const nextOffset = offset + header.frameLength;
      if (
        nextOffset + 4 <= endOffset &&
        !parseMpegFrameHeader(buffer, nextOffset)
      ) {
        offset += 1;
        continue;
      }
      locked = true;
    }

    totalSeconds += header.samplesPerFrame / header.sampleRate;
    offset += header.frameLength;
  }

  return Math.max(0, Math.round(totalSeconds));
}

/** Extrait les métadonnées ID3v2, la durée et éventuellement la pochette APIC. */
export function parseMp3Buffer(
  buffer: Buffer,
  options: { includeCoverData?: boolean } = {}
): ParsedMp3Metadata {
  const includeCoverData = options.includeCoverData ?? true;
  let audioOffset = 0;
  let title: string | null = null;
  let album: string | null = null;
  let genre: string | null = null;
  let bpm: number | null = null;
  let lyrics: string | null = null;
  let chosenCover: EmbeddedMp3Cover | null = null;
  let chosenCoverType = -1;
  let hasCover = false;
  let coverMimeType: string | null = null;

  if (
    buffer.length >= 10 &&
    buffer.subarray(0, 3).toString("ascii") === "ID3"
  ) {
    const major = buffer[3];
    const headerFlags = buffer[5];
    const tagSize = readSyncsafeInt(buffer, 6);
    const footerSize = major === 4 && (headerFlags & 0x10) !== 0 ? 10 : 0;
    const tagEnd = Math.min(buffer.length, 10 + tagSize);
    audioOffset = Math.min(buffer.length, tagEnd + footerSize);

    let tagData = buffer.subarray(10, tagEnd);
    const isGlobalUnsync = (headerFlags & 0x80) !== 0;
    if (isGlobalUnsync && major === 3) {
      tagData = undoUnsynchronisation(tagData);
    }

    let pos = 0;
    if ((headerFlags & 0x40) !== 0 && pos + 4 <= tagData.length) {
      const extSize =
        major === 4 ? readSyncsafeInt(tagData, pos) : tagData.readUInt32BE(pos);
      pos += major === 4 ? extSize : extSize + 4;
    }

    while (pos + 10 <= tagData.length && (major === 3 || major === 4)) {
      const frameId = tagData.subarray(pos, pos + 4).toString("latin1");
      if (frameId === "\0\0\0\0" || !/^[A-Z0-9]{4}$/.test(frameId)) {
        break;
      }
      const frameSize =
        major === 4
          ? readSyncsafeInt(tagData, pos + 4)
          : tagData.readUInt32BE(pos + 4);
      const frameFlags = tagData.readUInt16BE(pos + 8);
      if (frameSize <= 0 || pos + 10 + frameSize > tagData.length) {
        break;
      }

      let body = tagData.subarray(pos + 10, pos + 10 + frameSize);
      if (major === 4) {
        const frameUnsync = isGlobalUnsync || (frameFlags & 0x00_02) !== 0;
        const hasDataLengthIndicator = (frameFlags & 0x00_01) !== 0;
        if (frameUnsync) {
          body = undoUnsynchronisation(body);
        }
        if (hasDataLengthIndicator && body.length > 4) {
          body = body.subarray(4);
        }
      }

      if (frameId === "APIC") {
        const parsedPic = parseApicFrame(body);
        if (parsedPic) {
          hasCover = true;
          const isBetterCover =
            coverMimeType === null ||
            (parsedPic.pictureType === 3 && chosenCoverType !== 3);
          if (isBetterCover) {
            coverMimeType = parsedPic.cover.mimeType;
            chosenCoverType = parsedPic.pictureType;
            if (includeCoverData) {
              chosenCover = parsedPic.cover;
            }
          }
        }
      } else if (frameId === "TIT2" && body.length > 1 && !title) {
        title = decodeId3Text(body[0], body.subarray(1)) || null;
      } else if (frameId === "TALB" && body.length > 1 && !album) {
        album = decodeId3Text(body[0], body.subarray(1)) || null;
      } else if (frameId === "TCON" && body.length > 1 && !genre) {
        const rawGenre = decodeId3Text(body[0], body.subarray(1))
          .replace(/^\(\d+\)\s*/, "")
          .trim();
        genre = rawGenre || null;
      } else if (frameId === "TBPM" && body.length > 1 && bpm === null) {
        const rawBpm = Number.parseInt(
          decodeId3Text(body[0], body.subarray(1)),
          10
        );
        if (Number.isFinite(rawBpm) && rawBpm >= 30 && rawBpm <= 300) {
          bpm = rawBpm;
        }
      } else if ((frameId === "USLT" || frameId === "TXXX") && !lyrics) {
        lyrics = parseUsltOrTxxxLyrics(frameId, body);
      }

      pos += 10 + frameSize;
    }
  }

  return {
    album,
    audioOffset,
    bpm,
    cover: chosenCover,
    coverMimeType,
    durationSeconds: parseMp3DurationSeconds(buffer, audioOffset),
    genre,
    hasCover,
    lyrics,
    title,
  };
}
