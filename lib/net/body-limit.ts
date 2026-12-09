/**
 * Lecture bornée d'un corps de requête.
 *
 * `Content-Length` n'existe pas pour un corps envoyé en
 * `Transfer-Encoding: chunked`. Se fier au seul en-tête laissait donc passer un
 * corps arbitrairement volumineux : le serveur le bufferisait en entier avant
 * de découvrir sa taille.
 *
 * Le flux est lu morceau par morceau et la lecture est INTERROMPUE dès que la
 * limite réelle est franchie — le reste n'est jamais téléchargé ni conservé.
 * Module pur (aucun import serveur) pour être partagé et testé.
 */

export const WEB_SEARCH_BODY_MAX_BYTES = 16_384;

export type LimitedBody =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" };

export async function readBodyWithLimit(
  stream: ReadableStream<Uint8Array> | null | undefined,
  maxBytes: number
): Promise<LimitedBody> {
  if (!stream) {
    return { ok: true, text: "" };
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        // Le flux est abandonné ici : aucun octet supplémentaire n'est lu.
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Le lecteur a déjà été annulé ou relâché : rien à faire.
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}
