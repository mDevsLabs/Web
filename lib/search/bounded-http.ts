// Lecture HTTP bornée pour les sources de mAI Search.
//
// Les sources dédiées interrogent des API publiques : le délai et la taille
// de réponse doivent être bornés, sinon une réponse lente ou massive fait
// attendre toute la recherche. Le module est volontairement petit et sans
// dépendance : il est utilisé par GitHub et arXiv, et pourrait l'être par une
// future source.
//
// `null` plutôt qu'une exception : une source muette ne doit jamais faire
// échouer la recherche entière. L'appelant décide de la dégradation.

/** Lit le corps en texte, en refusant au-delà de `maxBytes`. */
export async function readCapped(
  response: Response,
  maxBytes: number
): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    // `response.text()` n'a aucun plafond : mieux vaut refuser une réponse
    // sans corps lisible que contourner la promesse de borne.
    return null;
  }
  const decoder = new TextDecoder();
  let total = 0;
  let texte = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      texte += decoder.decode(value, { stream: true });
    }
    texte += decoder.decode();
    return texte;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
