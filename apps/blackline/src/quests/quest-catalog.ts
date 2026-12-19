/**
 * Chargeur paresseux des deux catalogues JSON (200 quotidiennes + 200 hebdomadaires).
 * Regroupé dans un chunk Vite dédié (`quests-catalog`) pour préserver la légèreté
 * du bundle d'entrée.
 */

import hebdomadairesData from './hebdomadaires.json' with { type: 'json' };
import quotidiennesData from './quotidiennes.json' with { type: 'json' };
import type { CatalogQuetesBW, QueteBW } from './quest-types.ts';

let cached: CatalogQuetesBW | null = null;

function validateQuestList(list: unknown, expected: number, label: string): QueteBW[] {
  if (!Array.isArray(list) || list.length !== expected) {
    throw new Error(`Catalogue BlackWorld invalide (${label}) : ${Array.isArray(list) ? list.length : 'non-tableau'} (${expected} attendues).`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const q = list[i] as Record<string, unknown> | null;
    if (!q || typeof q.id !== 'string' || !q.id || seen.has(q.id)) {
      throw new Error(`Catalogue BlackWorld invalide (${label}[${i}]) : id manquant ou dupliqué.`);
    }
    if (typeof q.mesure !== 'string' || !q.mesure) {
      throw new Error(`Catalogue BlackWorld invalide (${label}[${i}]) : mesure manquante.`);
    }
    if (typeof q.objectif !== 'number' || !Number.isFinite(q.objectif) || q.objectif <= 0) {
      throw new Error(`Catalogue BlackWorld invalide (${label}[${i}]) : objectif invalide.`);
    }
    seen.add(q.id);
  }
  return list as QueteBW[];
}

export function getQuestCatalogSync(): CatalogQuetesBW {
  if (cached) return cached;
  // BL-83 : validation minimale des champs requis au chargement (pas seulement la longueur).
  const quotidiennes = validateQuestList(quotidiennesData, 200, 'quotidiennes');
  const hebdomadaires = validateQuestList(hebdomadairesData, 200, 'hebdomadaires');
  cached = { quotidiennes, hebdomadaires };
  return cached;
}

export async function loadQuestCatalog(): Promise<CatalogQuetesBW> {
  return getQuestCatalogSync();
}
