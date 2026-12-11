import type { FicheSynthese } from "@/lib/quizzly/synthese-data";

/**
 * Ordonnancement pur de répétition espacée (FSRS-lite / SM-2 borné) pour les
 * flashcards Quizzly (Lot F2). Zéro dépendance DB : horloge injectée pour
 * des tests déterministes.
 */

export type SrsGrade = 0 | 1 | 2 | 3; // 0: À revoir, 1: Difficile, 2: Bien, 3: Facile

export type SrsReviewState = {
  cardId: string;
  dueAt: Date;
  ease: number;
  intervalDays: number;
  lastGrade: SrsGrade;
  repetitions: number;
};

export type SrsFlashcard = {
  answer: string;
  cardId: string;
  hint?: string;
  question: string;
  source: "curriculum" | "user_import";
  subjectLabel: string;
  title: string;
};

export const SRS_MIN_EASE = 1.3;
export const SRS_MAX_EASE = 3.0;
export const SRS_DEFAULT_EASE = 2.5;
export const SRS_DAILY_NEW_CARDS_CAP = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export function scheduleSrsReview(params: {
  grade: SrsGrade;
  now: Date;
  previous?: Pick<
    SrsReviewState,
    "ease" | "intervalDays" | "repetitions"
  > | null;
}): Omit<SrsReviewState, "cardId"> {
  const prevEase = params.previous?.ease ?? SRS_DEFAULT_EASE;
  const prevInterval = params.previous?.intervalDays ?? 0;
  const prevReps = params.previous?.repetitions ?? 0;

  let ease = prevEase;
  let repetitions = prevReps;
  let intervalDays = prevInterval;

  switch (params.grade) {
    case 0: // À revoir
      repetitions = 0;
      intervalDays = 1;
      ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.2).toFixed(2)));
      break;
    case 1: // Difficile
      repetitions = prevReps + 1;
      intervalDays = Math.max(
        1,
        prevInterval === 0 ? 1 : Math.round(prevInterval * 1.2)
      );
      ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.15).toFixed(2)));
      break;
    case 2: // Bien
      repetitions = prevReps + 1;
      if (repetitions === 1) {
        intervalDays = 1;
      } else if (repetitions === 2) {
        intervalDays = 6;
      } else {
        intervalDays = Math.max(
          prevInterval + 1,
          Math.round(prevInterval * prevEase)
        );
      }
      break;
    case 3: // Facile
      repetitions = prevReps + 1;
      if (repetitions === 1) {
        intervalDays = 4;
      } else {
        intervalDays = Math.max(
          prevInterval + 2,
          Math.round(prevInterval * prevEase * 1.3)
        );
      }
      ease = Math.min(SRS_MAX_EASE, Number((prevEase + 0.15).toFixed(2)));
      break;
    default:
      intervalDays = 1;
  }

  return {
    dueAt: new Date(params.now.getTime() + intervalDays * DAY_MS),
    ease,
    intervalDays,
    lastGrade: params.grade,
    repetitions,
  };
}

/**
 * Construit de façon 100 % déterministe (zéro appel IA) les flashcards depuis
 * les fiches de synthèse du programme et les synthèses importées (Lot F1).
 */
export function buildFlashcardsFromSyntheses(params: {
  curriculumFiches: readonly FicheSynthese[];
  userSyntheses?: readonly {
    commonMistakes: string[];
    formulaOrRule?: string | null;
    id: string;
    keyPoints: string[];
    mnemonic?: string | null;
    summary: string;
    title: string;
  }[];
}): SrsFlashcard[] {
  const cards: SrsFlashcard[] = [];

  for (const fiche of params.curriculumFiches) {
    cards.push({
      answer: fiche.summary,
      cardId: `syn:${fiche.id}:summary`,
      hint: fiche.mnemonic,
      question: `Résume l'essentiel de : ${fiche.title}`,
      source: "curriculum",
      subjectLabel: fiche.subjectLabel,
      title: fiche.title,
    });
    if (fiche.formulaOrRule) {
      cards.push({
        answer: fiche.formulaOrRule,
        cardId: `syn:${fiche.id}:formula`,
        hint: fiche.mnemonic,
        question: `Quelle est la formule ou règle clé pour « ${fiche.title} » ?`,
        source: "curriculum",
        subjectLabel: fiche.subjectLabel,
        title: fiche.title,
      });
    }
    if (fiche.commonMistakes.length > 0) {
      cards.push({
        answer: fiche.commonMistakes.join(" • "),
        cardId: `syn:${fiche.id}:mistakes`,
        question: `Quelles erreurs fréquentes éviter sur « ${fiche.title} » ?`,
        source: "curriculum",
        subjectLabel: fiche.subjectLabel,
        title: fiche.title,
      });
    }
  }

  for (const syn of params.userSyntheses ?? []) {
    cards.push({
      answer: syn.summary,
      cardId: `user-syn:${syn.id}:summary`,
      hint: syn.mnemonic ?? undefined,
      question: `[Cours] Résume l'essentiel de : ${syn.title}`,
      source: "user_import",
      subjectLabel: "Cours personnel",
      title: syn.title,
    });
    for (let i = 0; i < Math.min(syn.keyPoints.length, 3); i += 1) {
      cards.push({
        answer: syn.keyPoints[i],
        cardId: `user-syn:${syn.id}:kp:${i}`,
        hint: syn.formulaOrRule ?? undefined,
        question: `[Cours] Point clé #${i + 1} sur « ${syn.title} »`,
        source: "user_import",
        subjectLabel: "Cours personnel",
        title: syn.title,
      });
    }
  }

  return cards;
}

/**
 * Construit la file quotidienne « À réviser » :
 * - toutes les cartes déjà connues et échues (`dueAt <= now`), triées de la
 *   plus ancienne à la plus récente ;
 * - amorçage borné à `dailyNewCap` (défaut 5) nouvelles cartes par session afin
 *   de ne jamais créer de file massive à l'inscription.
 */
export function buildDailySrsQueue(params: {
  allCards: readonly SrsFlashcard[];
  dailyNewCap?: number;
  now: Date;
  reviews: readonly Pick<SrsReviewState, "cardId" | "dueAt" | "repetitions">[];
}): {
  dueCards: SrsFlashcard[];
  newCards: SrsFlashcard[];
  queue: SrsFlashcard[];
} {
  const cap = params.dailyNewCap ?? SRS_DAILY_NEW_CARDS_CAP;
  const reviewMap = new Map(params.reviews.map((r) => [r.cardId, r]));

  const dueEntries: Array<{ card: SrsFlashcard; dueAtMs: number }> = [];
  const unseen: SrsFlashcard[] = [];

  for (const card of params.allCards) {
    const rev = reviewMap.get(card.cardId);
    if (!rev) {
      unseen.push(card);
    } else if (rev.dueAt.getTime() <= params.now.getTime()) {
      dueEntries.push({ card, dueAtMs: rev.dueAt.getTime() });
    }
  }

  dueEntries.sort((a, b) => a.dueAtMs - b.dueAtMs);
  const dueCards = dueEntries.map((e) => e.card);
  const newCards = unseen.slice(0, Math.max(0, cap));

  return {
    dueCards,
    newCards,
    queue: [...dueCards, ...newCards],
  };
}
