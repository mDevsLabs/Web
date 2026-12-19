/**
 * Façade client-safe des fiches de synthèse Quizzly 2.0.
 *
 * Les données proviennent exclusivement des 720 chapitres JSON unifiés
 * compilés dans `syntheses-manifest.generated.json` (plus aucune source parallèle).
 */

import manifesteSyntheses from "./syntheses-manifest.generated.json";

export type FicheSyntheseFlashcard = {
  answer: string;
  hint?: string;
  id: string;
  question: string;
};

export type FicheSynthese = {
  category: "sciences" | "lettres" | "humain" | "langues" | "numerique";
  chapterFile?: string;
  commonMistakes: string[];
  flashcards?: FicheSyntheseFlashcard[];
  formulaOrRule?: string;
  id: string;
  keyPoints: string[];
  mnemonic?: string;
  schoolYears: string[];
  subjectId: string;
  subjectLabel: string;
  summary: string;
  title: string;
};

export const FICHES_SYNTHESE: readonly FicheSynthese[] =
  manifesteSyntheses as readonly FicheSynthese[];

export function fichesPourNiveau(niveau: string): FicheSynthese[] {
  return FICHES_SYNTHESE.filter((f) => f.schoolYears.includes(niveau));
}

export function fichesPourMatiere(matiereId: string): FicheSynthese[] {
  return FICHES_SYNTHESE.filter((f) => f.subjectId === matiereId);
}
