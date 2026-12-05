/**
 * Chargeur paresseux des deux catalogues JSON (200 quotidiennes + 200 hebdomadaires).
 * Regroupé dans un chunk Vite dédié (`quests-catalog`) pour préserver la légèreté
 * du bundle d'entrée.
 */

import hebdomadairesData from './hebdomadaires.json' with { type: 'json' };
import quotidiennesData from './quotidiennes.json' with { type: 'json' };
import type { CatalogQuetesBW, QueteBW } from './quest-types.ts';

let cached: CatalogQuetesBW | null = null;

export function getQuestCatalogSync(): CatalogQuetesBW {
  if (cached) return cached;
  const quotidiennes = quotidiennesData as unknown as QueteBW[];
  const hebdomadaires = hebdomadairesData as unknown as QueteBW[];
  if (quotidiennes.length !== 200 || hebdomadaires.length !== 200) {
    throw new Error(
      `Catalogue BlackWorld invalide : ${quotidiennes.length} quotidiennes, ${hebdomadaires.length} hebdomadaires (200 attendues chacune).`
    );
  }
  cached = { quotidiennes, hebdomadaires };
  return cached;
}

export async function loadQuestCatalog(): Promise<CatalogQuetesBW> {
  return getQuestCatalogSync();
}
