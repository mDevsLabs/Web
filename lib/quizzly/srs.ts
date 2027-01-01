import type { SchoolYear } from "@/lib/quizzly/program";
import { matiereSuivie } from "@/lib/quizzly/subjects";
import type { FicheSynthese } from "@/lib/quizzly/synthese-data";

/**
 * Ordonnancement pur de répétition espacée **FSRS** (Free Spaced Repetition Scheduler)
 * pour les flashcards Quizzly 2.0 : fiches unifiées, cours importés et erreurs réelles.
 * Zéro dépendance DB : horloge injectée pour des tests déterministes.
 */

export type SrsGrade = 0 | 1 | 2 | 3; // 0: À revoir, 1: Difficile, 2: Bien, 3: Facile

export type SrsReviewState = {
  cardId: string;
  difficulty: number;
  dueAt: Date;
  ease: number;
  intervalDays: number;
  lapses: number;
  lastGrade: SrsGrade;
  repetitions: number;
  stability: number;
};

export type SrsFlashcard = {
  answer: string;
  cardId: string;
  chapterFile?: string;
  hint?: string;
  question: string;
  quizId?: string;
  source: "curriculum" | "user_import" | "mistake";
  subjectId?: string;
  subjectLabel: string;
  title: string;
};

export const SRS_MIN_EASE = 1.3;
export const SRS_MAX_EASE = 3.0;
export const SRS_DEFAULT_EASE = 2.5;
export const SRS_DEFAULT_STABILITY = 1;
export const SRS_DEFAULT_DIFFICULTY = 5;
export const SRS_DAILY_NEW_CARDS_CAP = 5;
export const SRS_DAILY_DUE_CAP = 20;
export const SRS_DAILY_XP_CAP = 20;
export const SRS_XP_GOOD = 2;
export const SRS_XP_LOW = 1;
export const SRS_DAILY_GEM_THRESHOLD = 5;
export const SRS_DAILY_GEM_REWARD = 3;

const FSRS_INITIAL_STABILITY = [0.5, 1.5, 3.0, 6.0] as const;
const FSRS_TARGET_RETENTION = 0.9;
const DAY_MS = 24 * 60 * 60 * 1000;

export function xpPourRevisionSrs(params: {
  grade: SrsGrade;
  xpDejaGagneAujourdHui: number;
}): number {
  const brut = params.grade >= 2 ? SRS_XP_GOOD : SRS_XP_LOW;
  const restant = Math.max(0, SRS_DAILY_XP_CAP - params.xpDejaGagneAujourdHui);
  return Math.min(brut, restant);
}

export function scheduleSrsReview(params: {
  grade: SrsGrade;
  now: Date;
  previous?:
    | (Pick<SrsReviewState, "ease" | "intervalDays" | "repetitions"> &
        Partial<Pick<SrsReviewState, "difficulty" | "lapses" | "stability">>)
    | null;
}): Omit<SrsReviewState, "cardId"> {
  const prevEase = params.previous?.ease ?? SRS_DEFAULT_EASE;
  const prevInterval = params.previous?.intervalDays ?? 0;
  const prevReps = params.previous?.repetitions ?? 0;
  const prevStability = params.previous?.stability ?? SRS_DEFAULT_STABILITY;
  const prevDifficulty = params.previous?.difficulty ?? SRS_DEFAULT_DIFFICULTY;
  const prevLapses = params.previous?.lapses ?? 0;

  let ease = prevEase;
  let repetitions = prevReps;
  let intervalDays: number;
  let stability = prevStability;
  let lapses = prevLapses;

  const deltaDiff = -(params.grade - 1.5) * 0.55;
  const difficulty = Number(
    Math.min(10, Math.max(1, prevDifficulty + deltaDiff)).toFixed(2)
  );

  if (prevReps === 0 && prevInterval === 0) {
    stability = FSRS_INITIAL_STABILITY[params.grade];
    if (params.grade === 0) {
      repetitions = 0;
      lapses = prevLapses + 1;
      intervalDays = 1;
      ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.2).toFixed(2)));
    } else if (params.grade === 1) {
      repetitions = 1;
      intervalDays = 1;
      ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.15).toFixed(2)));
    } else if (params.grade === 2) {
      repetitions = 1;
      intervalDays = 1;
    } else {
      repetitions = 1;
      intervalDays = 4;
      ease = Math.min(SRS_MAX_EASE, Number((prevEase + 0.15).toFixed(2)));
    }
  } else {
    switch (params.grade) {
      case 0:
        repetitions = 0;
        lapses = prevLapses + 1;
        stability = Math.max(0.5, Number((prevStability * 0.4).toFixed(2)));
        intervalDays = 1;
        ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.2).toFixed(2)));
        break;
      case 1:
        repetitions = prevReps + 1;
        stability = Number((prevStability * 1.25).toFixed(2));
        intervalDays = Math.max(
          1,
          prevInterval === 0 ? 1 : Math.round(prevInterval * 1.2)
        );
        ease = Math.max(SRS_MIN_EASE, Number((prevEase - 0.15).toFixed(2)));
        break;
      case 2: {
        repetitions = prevReps + 1;
        const gain = Math.max(
          1.3,
          1 + (11 - difficulty) * 0.18 * FSRS_TARGET_RETENTION
        );
        stability = Number((prevStability * gain).toFixed(2));
        intervalDays =
          repetitions === 2
            ? 6
            : Math.max(
                prevInterval + 1,
                Math.round(Math.max(prevInterval * prevEase, stability * 0.9))
              );
        break;
      }
      case 3: {
        repetitions = prevReps + 1;
        const gain = Math.max(1.7, 1 + (11 - difficulty) * 0.28);
        stability = Number((prevStability * gain).toFixed(2));
        intervalDays = Math.max(
          prevInterval + 2,
          Math.round(Math.max(prevInterval * prevEase * 1.3, stability * 1.15))
        );
        ease = Math.min(SRS_MAX_EASE, Number((prevEase + 0.15).toFixed(2)));
        break;
      }
      default:
        intervalDays = 1;
    }
  }

  return {
    difficulty,
    dueAt: new Date(params.now.getTime() + intervalDays * DAY_MS),
    ease,
    intervalDays,
    lapses,
    lastGrade: params.grade,
    repetitions,
    stability,
  };
}

/**
 * Construit de façon 100 % déterministe (zéro appel IA) les flashcards depuis
 * les fiches de synthèse unifiées du programme et les synthèses importées.
 */
export function buildFlashcardsFromSyntheses(params: {
  curriculumFiches: readonly FicheSynthese[];
  schoolYear?: SchoolYear;
  subjects?: readonly string[];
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
  const fichesFiltrees = params.schoolYear
    ? params.curriculumFiches.filter(
        (fiche) =>
          fiche.schoolYears.includes(params.schoolYear as SchoolYear) &&
          matiereSuivie(params.subjects ?? [], fiche.subjectId)
      )
    : params.curriculumFiches;

  for (const fiche of fichesFiltrees) {
    if (fiche.flashcards && fiche.flashcards.length > 0) {
      for (const fc of fiche.flashcards) {
        cards.push({
          answer: fc.answer,
          cardId: `chap:${fiche.id}:${fc.id}`,
          chapterFile: fiche.chapterFile,
          hint: fc.hint ?? fiche.mnemonic,
          question: fc.question,
          source: "curriculum",
          subjectId: fiche.subjectId,
          subjectLabel: fiche.subjectLabel,
          title: fiche.title,
        });
      }
    } else {
      cards.push({
        answer: fiche.summary,
        cardId: `syn:${fiche.id}:summary`,
        chapterFile: fiche.chapterFile,
        hint: fiche.mnemonic,
        question: `Résume l'essentiel de : ${fiche.title}`,
        source: "curriculum",
        subjectId: fiche.subjectId,
        subjectLabel: fiche.subjectLabel,
        title: fiche.title,
      });
      if (fiche.formulaOrRule) {
        cards.push({
          answer: fiche.formulaOrRule,
          cardId: `syn:${fiche.id}:formula`,
          chapterFile: fiche.chapterFile,
          hint: fiche.mnemonic,
          question: `Quelle est la formule ou règle clé pour « ${fiche.title} » ?`,
          source: "curriculum",
          subjectId: fiche.subjectId,
          subjectLabel: fiche.subjectLabel,
          title: fiche.title,
        });
      }
      if (fiche.commonMistakes.length > 0) {
        cards.push({
          answer: fiche.commonMistakes.join(" • "),
          cardId: `syn:${fiche.id}:mistakes`,
          chapterFile: fiche.chapterFile,
          question: `Quelles erreurs fréquentes éviter sur « ${fiche.title} » ?`,
          source: "curriculum",
          subjectId: fiche.subjectId,
          subjectLabel: fiche.subjectLabel,
          title: fiche.title,
        });
      }
    }
  }

  for (const syn of params.userSyntheses ?? []) {
    cards.push({
      answer: syn.summary,
      cardId: `user-syn:${syn.id}:summary`,
      hint: syn.mnemonic ?? undefined,
      question: `[Cours] Résume l'essentiel de : ${syn.title}`,
      source: "user_import",
      subjectId: "cours-personnel",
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
        subjectId: "cours-personnel",
        subjectLabel: "Cours personnel",
        title: syn.title,
      });
    }
  }

  return cards;
}

function repartirParMatiere(
  cartes: readonly SrsFlashcard[],
  limite: number
): SrsFlashcard[] {
  if (limite <= 0 || cartes.length === 0) {
    return [];
  }
  const groupes = new Map<string, SrsFlashcard[]>();
  for (const carte of cartes) {
    const bucket = groupes.get(carte.subjectLabel);
    if (bucket) {
      bucket.push(carte);
    } else {
      groupes.set(carte.subjectLabel, [carte]);
    }
  }
  const resultat: SrsFlashcard[] = [];
  const iterateurs = [...groupes.values()];
  let index = 0;
  while (resultat.length < limite && iterateurs.length > 0) {
    let progres = false;
    for (const bucket of iterateurs) {
      const candidate = bucket[index];
      if (candidate) {
        resultat.push(candidate);
        progres = true;
        if (resultat.length >= limite) {
          break;
        }
      }
    }
    if (!progres) {
      break;
    }
    index += 1;
  }
  return resultat;
}

/**
 * Construit la file quotidienne « À réviser » :
 * - cartes déjà connues et échues (`dueAt <= now`), triées de la plus ancienne
 *   à la plus récente et bornées à `dailyDueCap` (défaut 20) ;
 * - amorçage borné à `dailyNewCap` (défaut 5) nouvelles cartes réparties par
 *   matière afin d'éviter un flux monoculture ou massif.
 */
export function buildDailySrsQueue(params: {
  allCards: readonly SrsFlashcard[];
  dailyDueCap?: number;
  dailyNewCap?: number;
  now: Date;
  reviews: readonly Pick<SrsReviewState, "cardId" | "dueAt" | "repetitions">[];
}): {
  dueCards: SrsFlashcard[];
  newCards: SrsFlashcard[];
  queue: SrsFlashcard[];
} {
  const newCap = params.dailyNewCap ?? SRS_DAILY_NEW_CARDS_CAP;
  const dueCap = params.dailyDueCap ?? SRS_DAILY_DUE_CAP;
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
  const dueCards = dueEntries.slice(0, Math.max(0, dueCap)).map((e) => e.card);
  const newCards = repartirParMatiere(unseen, Math.max(0, newCap));

  return {
    dueCards,
    newCards,
    queue: [...dueCards, ...newCards],
  };
}
