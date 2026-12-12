/**
 * Validation pure (client-safe & testable) des fichiers audio soumis à la
 * transcription serveur : contrôle MIME, taille, signatures binaires magiques
 * anti-usurpation et estimation bornée de durée.
 */

export const MAX_TRANSCRIPTION_BYTES = 25 * 1024 * 1024; // 25 Mo
export const MAX_TRANSCRIPTION_SECONDS = 30 * 60; // 30 min

export type OpenRouterAudioInputFormat =
  | "aac"
  | "flac"
  | "m4a"
  | "mp3"
  | "ogg"
  | "wav"
  | "webm";

const MIME_TO_FORMAT: Record<string, OpenRouterAudioInputFormat> = {
  "audio/aac": "aac",
  "audio/flac": "flac",
  "audio/m4a": "m4a",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/wav": "wav",
  "audio/webm": "webm",
  "audio/x-flac": "flac",
  "audio/x-m4a": "m4a",
  "audio/x-wav": "wav",
  "video/webm": "webm",
};

export function normalizeAudioMime(rawMime: string): string {
  return rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function resolveTranscriptionFormat(
  rawMime: string
): OpenRouterAudioInputFormat | null {
  return MIME_TO_FORMAT[normalizeAudioMime(rawMime)] ?? null;
}

/**
 * Vérifie les octets d'en-tête réels du fichier audio pour bloquer tout fichier
 * non audio déguisé (HTML, exécutable, zip-bomb) avant tout appel fournisseur.
 */
export function hasValidAudioMagic(
  bytes: Uint8Array,
  format: OpenRouterAudioInputFormat
): boolean {
  if (bytes.length < 12) {
    return false;
  }
  const ascii4 = (offset: number) =>
    String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );

  switch (format) {
    case "wav":
      return ascii4(0) === "RIFF" && ascii4(8) === "WAVE";
    case "ogg":
      return ascii4(0) === "OggS";
    case "flac":
      return ascii4(0) === "fLaC";
    case "webm":
      return (
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
      );
    case "m4a":
      return ascii4(4) === "ftyp";
    case "mp3":
      return (
        (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || // ID3
        (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) // frame sync
      );
    case "aac":
      return (
        (bytes[0] === 0xff && (bytes[1] & 0xf0) === 0xf0) ||
        ascii4(4) === "ftyp"
      );
    default:
      return false;
  }
}

/** Estime la durée en secondes (exacte pour WAV PCM, bornée sinon). */
export function estimateAudioDurationSeconds(
  bytes: Uint8Array,
  format: OpenRouterAudioInputFormat,
  declaredSeconds?: number | null
): number {
  if (
    format === "wav" &&
    bytes.length >= 44 &&
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF"
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const byteRate = view.getUint32(28, true);
    if (byteRate > 0) {
      const dataSize = Math.max(0, bytes.length - 44);
      const computed = dataSize / byteRate;
      if (Number.isFinite(computed) && computed > 0) {
        return Math.ceil(computed);
      }
    }
  }
  if (
    typeof declaredSeconds === "number" &&
    Number.isFinite(declaredSeconds) &&
    declaredSeconds > 0
  ) {
    return Math.ceil(declaredSeconds);
  }
  // Estimation conservatrice ~16 Ko/s (128 kbps)
  return Math.max(1, Math.ceil(bytes.length / 16_000));
}

export function validateAudioForTranscription(params: {
  bytes: Uint8Array;
  declaredDurationSeconds?: number | null;
  maxDurationSeconds: number;
  mimeType: string;
}):
  | {
      durationSeconds: number;
      format: OpenRouterAudioInputFormat;
      ok: true;
    }
  | { message: string; ok: false; status: number } {
  const format = resolveTranscriptionFormat(params.mimeType);
  if (!format) {
    return {
      message:
        "Format audio non pris en charge (acceptés : mp3, wav, webm, ogg, m4a, flac, aac).",
      ok: false,
      status: 415,
    };
  }
  if (params.bytes.length === 0) {
    return { message: "Le fichier audio est vide.", ok: false, status: 400 };
  }
  if (params.bytes.length > MAX_TRANSCRIPTION_BYTES) {
    return {
      message: "Le fichier audio dépasse la limite autorisée (25 Mo).",
      ok: false,
      status: 413,
    };
  }
  if (!hasValidAudioMagic(params.bytes, format)) {
    return {
      message:
        "Le contenu du fichier ne correspond pas au format audio déclaré.",
      ok: false,
      status: 415,
    };
  }
  const durationSeconds = estimateAudioDurationSeconds(
    params.bytes,
    format,
    params.declaredDurationSeconds
  );
  const hardLimit = Math.min(
    MAX_TRANSCRIPTION_SECONDS,
    Math.max(1, params.maxDurationSeconds)
  );
  if (durationSeconds > hardLimit) {
    return {
      message: `La durée audio (${durationSeconds}s) dépasse le plafond autorisé (${hardLimit}s).`,
      ok: false,
      status: 400,
    };
  }
  return { durationSeconds, format, ok: true };
}
