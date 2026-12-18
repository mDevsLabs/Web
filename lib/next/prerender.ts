import { unstable_rethrow } from "next/navigation";

/**
 * Re-lance toute erreur interne Next.js (redirection, `notFound()`, ou abandon de
 * pré-rendu `HANGING_PROMISE_REJECTION`) même lorsqu'elle a été encapsulée par
 * un pilote tiers (ex. `DrizzleQueryError.cause -> NeonDbError.sourceError`).
 *
 * Empêche les `try/catch` défensifs d'enregistrer des faux positifs en production
 * et d'ouvrir de nouvelles requêtes réseau après la fin d'un pré-rendu PPR.
 */
export function rethrowIfPrerenderError(error: unknown): void {
  unstable_rethrow(error);

  const visited = new Set<unknown>();
  let current: unknown = error;
  for (
    let depth = 0;
    depth < 6 && current && typeof current === "object";
    depth++
  ) {
    if (visited.has(current)) {
      break;
    }
    visited.add(current);
    unstable_rethrow(current);

    const record = current as {
      cause?: unknown;
      digest?: unknown;
      sourceError?: unknown;
    };
    if (record.digest === "HANGING_PROMISE_REJECTION") {
      throw current;
    }
    current = record.sourceError ?? record.cause;
  }
}
