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

export async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<BoundedBodyResult> {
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
    return { ok: true, text: "" };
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
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const morceau of morceaux) {
    buffer.set(morceau, offset);
    offset += morceau.byteLength;
  }

  return {
    ok: true,
    text: new TextDecoder("utf-8", { fatal: false }).decode(buffer),
  };
}

/** Le `Content-Type` correspond-il à `application/json` (avec paramètres) ? */
export function estJson(request: Request): boolean {
  const ct = request.headers.get("content-type") ?? "";
  const mime = ct.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mime === "application/json" || mime.endsWith("+json");
}
