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

/**
 * Variante octets, pour les corps binaires et les multiparts : contrairement à
 * `readBoundedBody`, rien n'est décodé en UTF-8 (un décodage non fatal
 * corromprait silencieusement les fichiers). Le flux est annulé dès que la
 * limite réelle est franchie — y compris en `Transfer-Encoding: chunked`, où
 * aucun `Content-Length` n'est annoncé.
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

  const body = request.body;
  if (!body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = body.getReader();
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
