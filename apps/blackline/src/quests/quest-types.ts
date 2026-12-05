/**
 * Moteur pur et déterministe des quêtes BlackWorld (modèle Quizzly).
 *
 * 200 quêtes quotidiennes + 200 quêtes hebdomadaires stockées dans deux fichiers
 * JSON séparés (`quotidiennes.json` et `hebdomadaires.json`), tirées aléatoirement
 * par graine de période Europe/Paris (`AAAA-MM-JJ` et `AAAA-Wnn`).
 *
 * Ce module n'importe PAS les JSON directement afin de préserver le lazy-loading
 * du chunk `quests-catalog`.
 */

import type { Profile, QuestBook } from '../types.ts';

export const MESURES_QUOTIDIENNES = [
  'eliminations',
  'tirs_tete',
  'fusillades_resolues',
  'evenements_reussis',
  'quartiers_visites',
  'batiments_explores',
  'dialogues_citoyens',
  'operations_classiques',
] as const;

export const MESURES_HEBDOMADAIRES = [
  'eliminations',
  'tirs_tete',
  'fusillades_resolues',
  'evenements_reussis',
  'batiments_explores',
  'dialogues_citoyens',
  'jours_actifs',
  'quartiers_securises',
] as const;

export type MesureQueteBW =
  | (typeof MESURES_QUOTIDIENNES)[number]
  | (typeof MESURES_HEBDOMADAIRES)[number];

export type PorteeQueteBW = 'daily' | 'weekly';

export interface QueteBW {
  id: string;
  mesure: MesureQueteBW;
  titre: string;
  description: string;
  objectif: number;
  recompenseBw: number;
  recompenseXp: number;
}

export interface QueteActiveBW extends QueteBW {
  portee: PorteeQueteBW;
  periode: string;
  cle: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface CatalogQuetesBW {
  quotidiennes: readonly QueteBW[];
  hebdomadaires: readonly QueteBW[];
}

export const QUETES_PAR_JOUR = 5;
export const QUETES_PAR_SEMAINE = 5;

const JOUR_MS = 86_400_000;

/** Date civile `AAAA-MM-JJ` en fuseau Europe/Paris (identique à Quizzly). */
export function jourParis(instant: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Europe/Paris',
    year: 'numeric',
  }).format(instant);
}

/** Semaine ISO `AAAA-Wnn` calculée depuis un jour `AAAA-MM-JJ`. */
export function semaineIso(jour: string): string {
  const [annee, mois, quantieme] = jour.split('-').map(Number);
  const date = new Date(Date.UTC(annee, mois - 1, quantieme));
  const jourSemaine = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - jourSemaine);
  const debutAnnee = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const semaine = Math.ceil(((date.getTime() - debutAnnee.getTime()) / JOUR_MS + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(semaine).padStart(2, '0')}`;
}

export function cleQueteBW(portee: PorteeQueteBW, periode: string, id: string): string {
  return `${portee}:${periode}:${id}`;
}

function grainePeriode(periode: string): number {
  let hachage = 2_166_136_261;
  for (let i = 0; i < periode.length; i += 1) {
    hachage ^= periode.charCodeAt(i);
    hachage = Math.imul(hachage, 16_777_619);
  }
  return hachage >>> 0;
}

function aleaMulberry(graine: number): () => number {
  let etat = graine >>> 0;
  return () => {
    etat = (etat + 0x6d_2b_79_f5) | 0;
    let valeur = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    valeur ^= valeur + Math.imul(valeur ^ (valeur >>> 7), 61 | valeur);
    return ((valeur ^ (valeur >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Tire `count` quêtes de mesures distinctes de façon déterministe pour la période.
 * Même jour (ou même semaine ISO Europe/Paris) ⇒ même tirage ; change
 * aléatoirement dès minuit (quotidiennes) ou lundi 00:00 (hebdomadaires).
 */
export function tirerQuetesPeriode(
  catalogue: readonly QueteBW[],
  portee: PorteeQueteBW,
  periode: string,
  mesures: readonly MesureQueteBW[],
  count: number
): QueteBW[] {
  const next = aleaMulberry(grainePeriode(`${portee}:${periode}:blackworld`));
  const ordreMesures = [...mesures];
  for (let i = ordreMesures.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [ordreMesures[i], ordreMesures[j]] = [ordreMesures[j], ordreMesures[i]];
  }
  const retenues: QueteBW[] = [];
  for (const mesure of ordreMesures) {
    if (retenues.length >= count) break;
    const seau = catalogue.filter((q) => q.mesure === mesure);
    if (!seau.length) continue;
    const idx = Math.min(seau.length - 1, Math.floor(next() * seau.length));
    retenues.push(seau[idx]);
  }
  return retenues;
}

function ensureBook(profile: Profile): QuestBook {
  if (!profile.quests) {
    profile.quests = { entries: {}, activeDays: {} };
  }
  return profile.quests;
}

export function quetesActives(
  catalog: CatalogQuetesBW,
  profile: Profile,
  now: Date = new Date()
): { daily: QueteActiveBW[]; weekly: QueteActiveBW[]; jour: string; semaine: string } {
  const jour = jourParis(now);
  const semaine = semaineIso(jour);
  const book = profile.quests ?? { entries: {}, activeDays: {} };

  const hydrate = (
    liste: QueteBW[],
    portee: PorteeQueteBW,
    periode: string
  ): QueteActiveBW[] =>
    liste.map((q) => {
      const cle = cleQueteBW(portee, periode, q.id);
      const entry = book.entries[cle];
      const progress = Math.min(q.objectif, entry?.progress ?? 0);
      return {
        ...q,
        portee,
        periode,
        cle,
        progress,
        completed: progress >= q.objectif,
        claimed: entry?.claimed === true,
      };
    });

  const dailyRaw = tirerQuetesPeriode(
    catalog.quotidiennes,
    'daily',
    jour,
    MESURES_QUOTIDIENNES,
    QUETES_PAR_JOUR
  );
  const weeklyRaw = tirerQuetesPeriode(
    catalog.hebdomadaires,
    'weekly',
    semaine,
    MESURES_HEBDOMADAIRES,
    QUETES_PAR_SEMAINE
  );

  return {
    daily: hydrate(dailyRaw, 'daily', jour),
    weekly: hydrate(weeklyRaw, 'weekly', semaine),
    jour,
    semaine,
  };
}

/**
 * Enregistre une progression sur toutes les quêtes actives correspondant à `mesure`,
 * ainsi que le jour actif hebdomadaire (`jours_actifs`).
 * Retourne la liste des quêtes nouvellement complétées (pour notification HUD).
 */
export function enregistrerProgresQuete(
  catalog: CatalogQuetesBW,
  profile: Profile,
  mesure: MesureQueteBW,
  delta = 1,
  now: Date = new Date()
): QueteActiveBW[] {
  if (delta <= 0) return [];
  const book = ensureBook(profile);
  const { daily, weekly, jour, semaine } = quetesActives(catalog, profile, now);
  const newlyCompleted: QueteActiveBW[] = [];

  // Enregistre la présence du jour dans la semaine courante pour `jours_actifs`.
  const days = book.activeDays[semaine] ?? [];
  if (!days.includes(jour)) {
    days.push(jour);
    book.activeDays[semaine] = days.slice(0, 7);
  }

  for (const q of [...daily, ...weekly]) {
    const prev = book.entries[q.cle] ?? { progress: 0, claimed: false };
    let nextProgress = prev.progress;
    if (q.mesure === 'jours_actifs') {
      nextProgress = Math.min(q.objectif, book.activeDays[semaine]?.length ?? 1);
    } else if (q.mesure === mesure) {
      nextProgress = Math.min(q.objectif, prev.progress + Math.floor(delta));
    } else {
      continue;
    }
    const wasDone = prev.progress >= q.objectif;
    const isDone = nextProgress >= q.objectif;
    book.entries[q.cle] = { progress: nextProgress, claimed: prev.claimed };
    if (!wasDone && isDone) {
      newlyCompleted.push({ ...q, progress: nextProgress, completed: true, claimed: prev.claimed });
    }
  }
  return newlyCompleted;
}

/**
 * Réclame de façon idempotente la récompense (BW + XP) d'une quête complétée.
 */
export function reclamerQuete(
  catalog: CatalogQuetesBW,
  profile: Profile,
  cle: string,
  now: Date = new Date()
): { ok: boolean; bw: number; xp: number; titre?: string } {
  const { daily, weekly } = quetesActives(catalog, profile, now);
  const q = [...daily, ...weekly].find((item) => item.cle === cle);
  if (!q || !q.completed || q.claimed) return { ok: false, bw: 0, xp: 0 };
  const book = ensureBook(profile);
  book.entries[cle] = { progress: q.objectif, claimed: true };
  profile.bwBonus = Math.min(10_000_000, (profile.bwBonus ?? 0) + q.recompenseBw);
  profile.xp = Math.min(10_000_000, profile.xp + q.recompenseXp);
  return { ok: true, bw: q.recompenseBw, xp: q.recompenseXp, titre: q.titre };
}

export function compterQuetesReclamables(
  catalog: CatalogQuetesBW,
  profile: Profile,
  now: Date = new Date()
): number {
  const { daily, weekly } = quetesActives(catalog, profile, now);
  return [...daily, ...weekly].filter((q) => q.completed && !q.claimed).length;
}
