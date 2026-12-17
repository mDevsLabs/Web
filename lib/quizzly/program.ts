/**
 * Carte scolaire de Quizzly.
 *
 * Le tronc commun, de la 6e à la terminale, tient dans cette table : elle
 * fixe les dossiers, les titres de chapitres et l'ordre du parcours. Chaque
 * matière a dix chapitres. Les arts s'arrêtent après la 3e, la
 * philosophie n'existe qu'en terminale, et l'EMC est un chapitre
 * d'histoire-géographie — pas une matière à part. Les langues autres
 * que l'anglais et les spécialités du lycée complètent le tronc commun.
 */

export {
  CHAPTER_FILES,
  type ChapterFileName,
  type ChapterOrder,
  type ChapterSpec,
  SCHOOL_YEARS,
  type SchoolYear,
  type SubjectSpec,
  type UnitSpec,
} from "./program/shared";

import { PROGRAM_COLLEGE } from "./program/college";
import { PROGRAM_LYCEE } from "./program/lycee";
import {
  SCHOOL_YEARS,
  type SchoolYear,
  type SubjectSpec,
} from "./program/shared";

export const PROGRAM: Record<SchoolYear, readonly SubjectSpec[]> = {
  ...PROGRAM_COLLEGE,
  ...PROGRAM_LYCEE,
};

export function estAnneeScolaire(valeur: string): valeur is SchoolYear {
  return (SCHOOL_YEARS as readonly string[]).includes(valeur);
}

export function libelleAnnee(annee: SchoolYear): string {
  if (annee === "1ere") {
    return "1re";
  }
  if (annee === "terminale") {
    return "Terminale";
  }
  return annee;
}

export function matiereDuProgramme(
  annee: SchoolYear,
  matiereId: string
): SubjectSpec | undefined {
  return PROGRAM[annee].find((entree) => entree.id === matiereId);
}

/** Chemins relatifs `année/matière/0N.json` attendus sur le disque. */
export function cheminsChapitresAttendus(): string[] {
  const chemins: string[] = [];
  for (const annee of SCHOOL_YEARS) {
    for (const matiereCourante of PROGRAM[annee]) {
      for (const chapitre of matiereCourante.chapters) {
        chemins.push(`${annee}/${matiereCourante.id}/${chapitre.file}.json`);
      }
    }
  }
  return chemins;
}
