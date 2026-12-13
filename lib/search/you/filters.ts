import "server-only";

import {
  type MaiSearchSafetyLevel,
  normalizeMaiSearchSafetyLevel,
} from "../sources";
import type { SearchWebHit } from "./types";

/**
 * Termes qui signalent un contenu sensible.
 *
 * Le filtre est LÉXICAL et non contextuel : c'est le seul moyen fiable
 * quand le moteur de recherche ne fournit aucun signalement structuré.
 * Une liste courte et explicite vaut mieux qu'une heuristique floue — le
 * mode « strict » doit retirer ce qui est manifestement sensible, pas
 *ombrer les résultats d'une recherche technique.
 */
const TERMES_SENSIBLES = [
  "porn",
  "porno",
  "xxx",
  "sex cam",
  "nude",
  "nudes",
  "onlyfans",
  "escort",
  "hentai",
  "nsfw",
  "suicide",
  "self-harm",
  "self harm",
  "kill yourself",
  "how to make a bomb",
  "fabricate bomb",
  "child abuse",
  "csam",
];

/**
 * Retire les résultats dont le titre ou l'extrait contient un terme
 * sensible.
 *
 * `low` (aucun) ne retire rien. `medium` retire les occurrences multiples —
 * un terme isolé dans un extrait peut être une mentioneze innocente
 * (« le film X Rated » dans un article de cinéma). `strict` retire toute
 * occurrence.
 */
export function filterBySafety(
  hits: SearchWebHit[],
  level: MaiSearchSafetyLevel
): SearchWebHit[] {
  const niveau = normalizeMaiSearchSafetyLevel(level);
  if (niveau === "low") {
    return hits;
  }
  const seuil = niveau === "strict" ? 1 : 2;
  return hits.filter((hit) => {
    const texte = `${hit.title} ${hit.snippet}`.toLowerCase();
    let occurrences = 0;
    for (const terme of TERMES_SENSIBLES) {
      if (texte.includes(terme)) {
        occurrences += 1;
      }
    }
    return occurrences < seuil;
  });
}

/**
 * Une requête « factuelle » ressemble à une question sur un sujet
 * documenté : Wikipédia doit alors passer en tête des résultats.
 *
 * Heuristique volontairement simple : la présence d'un mot interrogatif
 * ou d'un nom propre majuscule signale une recherche encyclopédique.
 */
export function looksFactual(query: string): boolean {
  const texte = query.trim();
  if (!texte) {
    return false;
  }
  if (
    /\b(qui|quoi|quel|quelle|quels|quelles|comment|quand|où|ou|pourquoi|combien|est-ce|definition|définition|origine|histoire)\b/i.test(
      texte
    )
  ) {
    return true;
  }
  // Un nom propre en tête de requête (« Ada Lovelace », « Tour Eiffel »).
  return /^[A-ZÀ-Ý][\w'’-]+(\s+[A-ZÀ-Ý][\w'’-]+)+/.test(texte);
}
