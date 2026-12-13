import "server-only";

/**
 * Récupère les clés You.com disponibles dans l'environnement.
 */
export function getYouApiKeys(): string[] {
  const keys: string[] = [];
  const candidateKeys = [
    process.env.YOU_API_KEY_1,
    process.env.YOU_API_KEY_2,
    process.env.YOU_API_KEY_3,
    process.env.YOU_API_KEY,
    process.env.YDC_API_KEY,
  ];

  for (const k of candidateKeys) {
    const clean = k?.trim();
    if (clean && !keys.includes(clean)) {
      keys.push(clean);
    }
  }

  return keys;
}

/**
 * Renvoie la première tentative qui aboutit, les autres étant abandonnées.
 *
 * C'est le cœur de la rapidité de mAI Search. Les tentatives étaient
 * SÉQUENTIELLES : trois clés et trois points d'entrée, c'est neuf requêtes
 * les unes après les autres, chacune bornée à quatre secondes. Une clé
 * expirée suffisait donc à faire attendre l'utilisateur plus de trente
 * secondes pour un résultat qui était disponible sur la clé suivante.
 *
 * Ici, les tentatives d'un même tour partent EN PARALLÈLE et la première
 * réponse exploitable gagne. Le délai maximal d'un tour passe de « clés ×
 * points d'entrée × 4 s » à « 4 s », et les tours restants ne sont tentés que
 * si le tour courant échoue — donc jamais dans le cas courant.
 */
export const YOU_RACE_CANCELLED_REASON = "race_cancelled";

const youRaceTelemetry = {
  errors: 0,
  raceCancelled: 0,
  timeouts: 0,
  wins: 0,
};

export function getYouRaceTelemetry() {
  return { ...youRaceTelemetry };
}

export function resetYouRaceTelemetry(): void {
  youRaceTelemetry.errors = 0;
  youRaceTelemetry.raceCancelled = 0;
  youRaceTelemetry.timeouts = 0;
  youRaceTelemetry.wins = 0;
}

function isTimeoutError(error: unknown, timeoutSignal: AbortSignal): boolean {
  if (timeoutSignal.aborted) return true;
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      timeoutSignal.reason === error ||
      error.message.toLowerCase().includes("timed out"))
  );
}

export function recordYouAttemptFailure(params: {
  error: unknown;
  label: string;
  raceSignal?: AbortSignal;
  timeoutSignal: AbortSignal;
}): void {
  const { error, label, raceSignal, timeoutSignal } = params;
  if (raceSignal?.aborted && raceSignal.reason === YOU_RACE_CANCELLED_REASON) {
    youRaceTelemetry.raceCancelled += 1;
    console.info(
      JSON.stringify({
        event: "you_search_attempt",
        outcome: "race_cancelled",
        target: label,
      })
    );
    return;
  }
  if (isTimeoutError(error, timeoutSignal)) {
    youRaceTelemetry.timeouts += 1;
    console.warn(
      JSON.stringify({
        event: "you_search_attempt",
        outcome: "timeout",
        target: label,
      })
    );
    return;
  }
  youRaceTelemetry.errors += 1;
}

/**
 * Exécute les tentatives d'un même tour EN PARALLÈLE : dès que la première
 * répond avec une valeur non nulle, toutes les tentatives perdantes encore en
 * vol sont annulées immédiatement (`AbortController.abort`) afin de ne pas
 * consommer de crédits You.com supplémentaires.
 */
export async function raceFirst<T>(
  tentatives: Array<(signal: AbortSignal) => Promise<T | null>>
): Promise<T | null> {
  if (tentatives.length === 0) {
    return null;
  }
  const controllers = tentatives.map(() => new AbortController());
  let winnerIndex = -1;

  try {
    return await Promise.any(
      tentatives.map(async (tentative, index) => {
        const valeur = await tentative(controllers[index].signal);
        if (valeur === null || valeur === undefined) {
          throw new Error("empty_attempt");
        }
        if (winnerIndex === -1) {
          winnerIndex = index;
          youRaceTelemetry.wins += 1;
          for (let j = 0; j < controllers.length; j += 1) {
            if (j !== index && !controllers[j].signal.aborted) {
              controllers[j].abort(YOU_RACE_CANCELLED_REASON);
            }
          }
        }
        return valeur;
      })
    );
  } catch {
    return null;
  }
}
