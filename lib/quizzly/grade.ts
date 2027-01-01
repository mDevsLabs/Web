/**
 * Correction déterministe d'un quiz Quizzly 2.0.
 *
 * Supporte les questions QCM (unique/multiple), vrai/faux, mise en ordre,
 * associations, texte à trous et réponse courte. Une question sans réponse est
 * considérée fausse.
 */

import { QUESTIONS_PER_QUIZ, quizReussi } from "@/lib/quizzly/rules";
import type { QuizQuestion, SubmittedAnswer } from "@/lib/quizzly/schema";

export type GradeRow = {
  correct: boolean;
  expectedIndexes: number[];
  expectedText?: string;
  explanation: string;
  givenIndexes: number[];
  questionId: string;
};

export type GradeOutcome = {
  correctCount: number;
  passed: boolean;
  results: GradeRow[];
  totalCount: number;
  wrongCount: number;
};

function memeEnsemble(gauche: number[], droite: number[]): boolean {
  if (gauche.length !== droite.length) {
    return false;
  }
  return gauche.every((valeur, index) => valeur === droite[index]);
}

function normaliserTexteReponse(brut: string): string {
  return brut
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`]/g, "'")
    .replace(/\s+/g, " ");
}

export function corrigerQuiz(
  questions: readonly QuizQuestion[],
  reponses: readonly SubmittedAnswer[]
): GradeOutcome {
  const parQuestion = new Map<string, SubmittedAnswer>();
  for (const reponse of reponses) {
    parQuestion.set(reponse.questionId, reponse);
  }
  const results = questions.map((question) => {
    const donnee = parQuestion.get(question.id);

    if (question.type === "ordering") {
      const ordreRecu = (donnee?.selectedIndexes ?? []).filter(
        (index) => index >= 0 && index < question.options.length
      );
      const expectedIndexes = [...question.correctAnswers];
      const correct =
        ordreRecu.length === expectedIndexes.length &&
        memeEnsemble(ordreRecu, expectedIndexes);
      return {
        correct,
        expectedIndexes,
        explanation: question.explanation,
        givenIndexes: ordreRecu,
        questionId: question.id,
      };
    }

    if (question.type === "matching") {
      const pairs = question.pairs ?? [];
      const recues = donnee?.matchingPairs ?? {};
      const correct =
        pairs.length > 0 &&
        pairs.every(
          (paire) =>
            normaliserTexteReponse(recues[paire.left] ?? "") ===
            normaliserTexteReponse(paire.right)
        );
      return {
        correct,
        expectedIndexes: [],
        expectedText: pairs.map((p) => `${p.left} → ${p.right}`).join(" · "),
        explanation: question.explanation,
        givenIndexes: [],
        questionId: question.id,
      };
    }

    if (question.type === "fill_blank" || question.type === "short_answer") {
      const attendues = question.acceptedAnswers ?? [];
      const saisie = donnee?.textAnswer ?? "";
      const normSaisie = normaliserTexteReponse(saisie);
      const correct =
        normSaisie.length > 0 &&
        attendues.some((ans) => normaliserTexteReponse(ans) === normSaisie);
      return {
        correct,
        expectedIndexes: [],
        expectedText: attendues[0] ?? "",
        explanation: question.explanation,
        givenIndexes: [],
        questionId: question.id,
      };
    }

    const givenIndexes = [
      ...new Set(
        (donnee?.selectedIndexes ?? []).filter(
          (index) => index >= 0 && index < question.options.length
        )
      ),
    ].sort((a, b) => a - b);
    const expectedIndexes = [...question.correctAnswers].sort((a, b) => a - b);
    const correct = memeEnsemble(givenIndexes, expectedIndexes);
    return {
      correct,
      expectedIndexes,
      explanation: question.explanation,
      givenIndexes,
      questionId: question.id,
    };
  });
  const correctCount = results.filter((ligne) => ligne.correct).length;
  return {
    correctCount,
    passed: quizReussi(correctCount),
    results,
    totalCount: questions.length || QUESTIONS_PER_QUIZ,
    wrongCount: results.length - correctCount,
  };
}

export function corrigerQuestion(
  question: QuizQuestion,
  selectedIndexes: readonly number[],
  extras?: {
    matchingPairs?: Record<string, string>;
    textAnswer?: string;
  }
): GradeRow {
  const note = corrigerQuiz(
    [question],
    [
      {
        matchingPairs: extras?.matchingPairs,
        questionId: question.id,
        selectedIndexes: [...selectedIndexes],
        textAnswer: extras?.textAnswer,
      },
    ]
  );
  const ligne = note.results[0];
  if (!ligne) {
    throw new Error("Question sans correction.");
  }
  return ligne;
}
