/**
 * Coût bcrypt UNIQUE du produit.
 *
 * Pourquoi ce module : `lib/auth/server-auth.ts` hachait à 10 tandis que le
 * backend Deno (`config.ts`) et `lib/vibe/server/api/backend/config.ts`
 * hachaient à 12. Un mot de passe créé côté Next était donc plus faible que
 * celui créé côté backend, sans qu'aucune erreur ne le signale. Toute écriture
 * de mot de passe côté Next doit passer par cette constante ; seul
 * `config.ts` (runtime Deno, hors bundle Next) en garde une copie miroir.
 */
import { TIMING_EQUALIZER_HASH } from "./safe-bcrypt";

export const BCRYPT_ROUNDS = 12;

/**
 * Hash constant dont le seul rôle est d'occuper le même temps de calcul qu'une
 * vérification réelle quand l'identifiant n'existe pas. Il n'est jamais utilisé
 * pour accepter une connexion.
 *
 * Le coût DOIT être celui de `BCRYPT_ROUNDS` : un égaliseur à 12 face à des
 * comptes hachés à 10 rendait les comptes inexistants plus LENTS, ce qui est
 * un oracle d'énumération tout aussi exploitable que l'inverse. La constante
 * est partagée avec `lib/auth/safe-bcrypt.ts` pour qu'elles ne divergent pas.
 */
export const BCRYPT_TIMING_EQUALIZER_HASH = TIMING_EQUALIZER_HASH;

/** Coût déclaré par un hash bcrypt (`$2b$12$…`), ou `null` si illisible. */
export function bcryptCostOfHash(hash: string): number | null {
  const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
  if (!match) {
    return null;
  }
  const cost = Number.parseInt(match[1], 10);
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Garde de démarrage : l'égaliseur et le hachage doivent partager le coût.
 * Une dérive est une faille de timing, pas un détail de configuration.
 */
export function assertTimingEqualizerCost(): void {
  if (bcryptCostOfHash(BCRYPT_TIMING_EQUALIZER_HASH) !== BCRYPT_ROUNDS) {
    throw new Error(
      "BCRYPT_TIMING_EQUALIZER_HASH doit utiliser le même coût que BCRYPT_ROUNDS."
    );
  }
}
