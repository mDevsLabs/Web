import "server-only";

/**
 * LECTURE D'UN CORPS DE REQUÊTE BORNÉ EN OCTETS
 *
 * `request.json()` / `request.text()` lisent TOUT le corps avant toute
 * vérification de taille : un attaquant peut forcer une allocation mémoire
 * arbitraire (DoS) avant d'être rejeté. Ce helper :
 *  • rejette d'abord un `Content-Length` annoncé trop grand ;
 *  • lit le flux `request.body` PAR MORCEAUX et s'arrête dès `maxBytes`
 *    dépassés (`reader.cancel()`), sans jamais bufferiser plus que la borne ;
 *  • décode en UTF-8 strict. Rien n'est parsé ici.
 */

export type BoundedBodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" | "read_error" };

export type BoundedBodyBytesResult =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; reason: "too_large" | "read_error" };

const DECOMPRESSED_SLICE_BYTES = 64 * 1024;

type SupportedEncoding = "gzip" | "deflate";

function parseContentEncodings(
  header: string | null
): SupportedEncoding[] | null {
  if (!header) {
    return [];
  }
  const tokens = header
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0 && part !== "identity");
  if (tokens.length === 0) {
    return [];
  }
  const resolved: SupportedEncoding[] = [];
  for (const token of tokens) {
    if (token === "gzip" || token === "x-gzip") {
      resolved.push("gzip");
      continue;
    }
    if (token === "deflate") {
      resolved.push("deflate");
      continue;
    }
    return null;
  }
  return resolved;
}

async function readStreamBounded(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<BoundedBodyBytesResult> {
  const reader = stream.getReader();
  const morceaux: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
          return { ok: false, reason: "too_large" };
        }
        morceaux.push(value);
      }
    }
  } catch {
    return { ok: false, reason: "read_error" };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lecteur déjà annulé : rien à relâcher.
    }
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const morceau of morceaux) {
    buffer.set(morceau, offset);
    offset += morceau.byteLength;
  }

  return { ok: true, bytes: buffer };
}

async function decompressBounded(
  input: Uint8Array<ArrayBuffer>,
  encoding: SupportedEncoding,
  maxBytes: number
): Promise<BoundedBodyBytesResult> {
  const ds = new DecompressionStream(encoding);
  const readPromise = readStreamBounded(ds.readable, maxBytes);
  const writer = ds.writable.getWriter();

  const writePromise = (async () => {
    try {
      for (
        let offset = 0;
        offset < input.byteLength;
        offset += DECOMPRESSED_SLICE_BYTES
      ) {
        await writer.write(
          input.subarray(
            offset,
            Math.min(offset + DECOMPRESSED_SLICE_BYTES, input.byteLength)
          )
        );
      }
      await writer.close();
    } catch {
      // Le flux a été annulé côté lecteur (ex. gzip bomb ou flux corrompu).
    }
  })();

  const [result] = await Promise.all([readPromise, writePromise]);
  return result;
}

/**
 * Variante octets, pour les corps binaires et les multiparts : contrairement à
 * `readBoundedBody`, rien n'est décodé en UTF-8 (un décodage non fatal
 * corromprait silencieusement les fichiers). Le flux est annulé dès que la
 * limite réelle est franchie — y compris en `Transfer-Encoding: chunked`, où
 * aucun `Content-Length` n'est annoncé. Si `Content-Encoding` vaut `gzip` ou
 * `deflate`, la décompression reste également bornée par `maxBytes`.
 */
export async function readBoundedBodyBytes(
  request: Request,
  maxBytes: number
): Promise<BoundedBodyBytesResult> {
  const lenHeader = request.headers.get("content-length");
  if (lenHeader !== null) {
    const annonce = Number(lenHeader);
    // Content-Length invalide ou déjà au-dessus de la borne -> rejet immédiat.
    if (!Number.isFinite(annonce) || annonce < 0 || annonce > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  const encodings = parseContentEncodings(
    request.headers.get("content-encoding")
  );
  if (encodings === null) {
    return { ok: false, reason: "read_error" };
  }

  const body = request.body;
  if (!body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const rawResult = await readStreamBounded(body, maxBytes);
  if (
    !rawResult.ok ||
    encodings.length === 0 ||
    rawResult.bytes.byteLength === 0
  ) {
    return rawResult;
  }

  // Appliquer les décompressions dans l'ordre inverse de l'en-tête HTTP.
  let current = rawResult.bytes;
  for (let i = encodings.length - 1; i >= 0; i -= 1) {
    const decompressed = await decompressBounded(
      current,
      encodings[i],
      maxBytes
    );
    if (!decompressed.ok) {
      return decompressed;
    }
    current = decompressed.bytes;
  }

  return { ok: true, bytes: current };
}

export async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<BoundedBodyResult> {
  const lecture = await readBoundedBodyBytes(request, maxBytes);
  if (!lecture.ok) {
    return lecture;
  }
  return {
    ok: true,
    text: new TextDecoder("utf-8", { fatal: false }).decode(lecture.bytes),
  };
}

export type BoundedMultipartResult =
  | { ok: true; formData: FormData }
  | {
      ok: false;
      reason: "too_large" | "read_error" | "invalid_multipart";
    };

/**
 * Multipart analysé UNIQUEMENT après bornage du flux. `request.formData()`
 * materialise tout le corps avant tout contrôle de taille : un envoi chunked
 * de plusieurs gigaoctets pouvait épuiser la mémoire avant d'être refusé.
 */
export async function readBoundedMultipart(
  request: Request,
  maxBytes: number
): Promise<BoundedMultipartResult> {
  const lecture = await readBoundedBodyBytes(request, maxBytes);
  if (!lecture.ok) {
    return lecture;
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return { ok: false, reason: "invalid_multipart" };
  }

  try {
    const formData = await new Response(lecture.bytes, {
      headers: { "content-type": contentType },
    }).formData();
    return { ok: true, formData };
  } catch {
    return { ok: false, reason: "invalid_multipart" };
  }
}

/** Le `Content-Type` correspond-il à `application/json` (avec paramètres) ? */
export function estJson(request: Request): boolean {
  const ct = request.headers.get("content-type") ?? "";
  const mime = ct.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mime === "application/json" || mime.endsWith("+json");
}
