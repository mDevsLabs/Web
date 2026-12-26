/**
 * Forme unifiée d'un chapitre Quizzly 2.0.
 *
 * Un fichier JSON est un chapitre : fiche de synthèse optionnelle, cartes SRS
 * optionnelles, et 2 unités × 10 quiz × 10 questions (QCM, vrai/faux, ordre,
 * associations, texte à trous, réponse courte, avec support média).
 * La correction reste côté serveur ; `versQuizPublic` la retire avant envoi.
 */

import { z } from "zod";
import { SCHOOL_YEARS } from "@/lib/quizzly/program";

const INDEX_QUIZ = /^q(?:0[1-9]|10)$/;

export const QUESTION_TYPES = [
  "single_choice",
  "multiple_choice",
  "true_false",
  "fill_blank",
  "short_answer",
  "ordering",
  "matching",
] as const;

export type QuizQuestionType = (typeof QUESTION_TYPES)[number];

export const questionMediaSchema = z
  .object({
    alt: z.string().min(1).max(200).optional(),
    src: z.string().min(1).max(300).optional(),
    svg: z.string().min(1).max(8000).optional(),
    ttsText: z.string().min(1).max(400).optional(),
    type: z.enum(["image", "svg", "audio"]),
  })
  .strict();

export type QuestionMedia = z.infer<typeof questionMediaSchema>;

export const matchingPairSchema = z
  .object({
    left: z.string().min(1).max(160),
    right: z.string().min(1).max(160),
  })
  .strict();

export const questionSchema = z
  .object({
    acceptedAnswers: z
      .array(z.string().min(1).max(160))
      .min(1)
      .max(12)
      .optional(),
    correctAnswers: z.array(z.number().int().nonnegative()).max(6).default([]),
    explanation: z.string().min(1).max(400),
    id: z.string().regex(/^q(?:[1-9]|10)$/),
    media: questionMediaSchema.optional(),
    options: z.array(z.string().min(1).max(160)).max(6).default([]),
    pairs: z.array(matchingPairSchema).min(2).max(6).optional(),
    question: z.string().min(1).max(300),
    type: z.enum(QUESTION_TYPES),
  })
  .superRefine((question, ctx) => {
    if (
      question.type === "single_choice" ||
      question.type === "multiple_choice"
    ) {
      if (question.options.length !== 4) {
        ctx.addIssue({
          code: "custom",
          message: "Une question à choix a exactement 4 options.",
          path: ["options"],
        });
      }
      const vues = new Set<number>();
      for (const reponse of question.correctAnswers) {
        if (reponse >= question.options.length) {
          ctx.addIssue({
            code: "custom",
            message: "Une réponse correcte est hors des options.",
            path: ["correctAnswers"],
          });
        }
        if (vues.has(reponse)) {
          ctx.addIssue({
            code: "custom",
            message: "Les réponses correctes doivent être uniques.",
            path: ["correctAnswers"],
          });
        }
        vues.add(reponse);
      }
      if (
        question.type === "single_choice" &&
        question.correctAnswers.length !== 1
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Un choix unique a exactement une bonne réponse.",
          path: ["correctAnswers"],
        });
      }
      if (
        question.type === "multiple_choice" &&
        question.correctAnswers.length < 2
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Un choix multiple a au moins deux bonnes réponses.",
          path: ["correctAnswers"],
        });
      }
      const textes = new Set(question.options.map((option) => option.trim()));
      if (textes.size !== question.options.length) {
        ctx.addIssue({
          code: "custom",
          message: "Les options d'une question sont distinctes.",
          path: ["options"],
        });
      }
      return;
    }

    if (question.type === "true_false") {
      if (
        question.options.length !== 2 ||
        question.correctAnswers.length !== 1
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Un vrai/faux a 2 options et 1 réponse.",
          path: ["options"],
        });
      }
      return;
    }

    if (question.type === "fill_blank" || question.type === "short_answer") {
      if (!question.acceptedAnswers || question.acceptedAnswers.length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "Une réponse attendue textuelle est requise.",
          path: ["acceptedAnswers"],
        });
      }
      return;
    }

    if (question.type === "ordering") {
      if (
        question.options.length < 3 ||
        question.correctAnswers.length !== question.options.length
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Une mise en ordre demande au moins 3 éléments ordonnés.",
          path: ["correctAnswers"],
        });
      }
      return;
    }

    if (question.type === "matching") {
      if (!question.pairs || question.pairs.length < 2) {
        ctx.addIssue({
          code: "custom",
          message: "Les associations exigent au moins 2 paires.",
          path: ["pairs"],
        });
      }
    }
  });

export const chapterSummarySheetSchema = z
  .object({
    category: z
      .enum(["sciences", "lettres", "humain", "langues", "numerique"])
      .optional(),
    commonMistakes: z.array(z.string().min(1).max(240)).max(8).default([]),
    formulaOrRule: z.string().max(260).optional(),
    keyPoints: z.array(z.string().min(1).max(260)).min(1).max(8),
    mnemonic: z.string().max(240).optional(),
    summary: z.string().min(1).max(500),
    title: z.string().min(1).max(160),
  })
  .strict();

export type ChapterSummarySheet = z.infer<typeof chapterSummarySheetSchema>;

export const chapterFlashcardSchema = z
  .object({
    answer: z.string().min(1).max(320),
    hint: z.string().max(240).optional(),
    id: z.string().min(1).max(60),
    question: z.string().min(1).max(240),
  })
  .strict();

export type ChapterFlashcard = z.infer<typeof chapterFlashcardSchema>;

const quizSchema = z.object({
  id: z.string().regex(INDEX_QUIZ),
  questions: z.array(questionSchema).length(10),
  title: z.string().min(1).max(120),
});

const uniteSchema = z.object({
  id: z.enum(["u1", "u2"]),
  order: z.union([z.literal(1), z.literal(2)]),
  quizzes: z.array(quizSchema).length(10),
  title: z.string().min(1).max(160),
});

export const chapterSchema = z
  .object({
    flashcards: z.array(chapterFlashcardSchema).max(24).optional(),
    id: z.string().min(1).max(80),
    order: z.number().int().min(1).max(10),
    subject: z.string().regex(/^[a-z0-9-]+$/),
    summarySheet: chapterSummarySheetSchema.optional(),
    title: z.string().min(1).max(160),
    units: z.tuple([uniteSchema, uniteSchema]),
    year: z.enum(SCHOOL_YEARS),
  })
  .superRefine((chapitre, ctx) => {
    const [premiere, seconde] = chapitre.units;
    if (premiere.id !== "u1" || premiere.order !== 1) {
      ctx.addIssue({
        code: "custom",
        message: "La première unité est u1, d'ordre 1.",
        path: ["units", 0],
      });
    }
    if (seconde.id !== "u2" || seconde.order !== 2) {
      ctx.addIssue({
        code: "custom",
        message: "La seconde unité est u2, d'ordre 2.",
        path: ["units", 1],
      });
    }
    for (const [indexUnite, unite] of chapitre.units.entries()) {
      const identifiantsQuestions = new Set<string>();
      unite.quizzes.forEach((quiz, indexQuiz) => {
        const attendu = `q${String(indexQuiz + 1).padStart(2, "0")}`;
        if (quiz.id !== attendu) {
          ctx.addIssue({
            code: "custom",
            message: `Le quiz ${indexQuiz + 1} porte l'identifiant ${attendu}.`,
            path: ["units", indexUnite, "quizzes", indexQuiz, "id"],
          });
        }
        const multiples = quiz.questions.filter(
          (question) => question.type === "multiple_choice"
        ).length;
        const vus = new Set<string>();
        const hasV2 = quiz.questions.some(
          (q) => q.type !== "single_choice" && q.type !== "multiple_choice"
        );
        if (!hasV2 && (multiples < 1 || multiples > 2)) {
          ctx.addIssue({
            code: "custom",
            message: "Chaque quiz contient 1 ou 2 choix multiples.",
            path: ["units", indexUnite, "quizzes", indexQuiz, "questions"],
          });
        }
        for (const question of quiz.questions) {
          if (vus.has(question.id)) {
            ctx.addIssue({
              code: "custom",
              message:
                "Les questions d'un quiz ont des identifiants distincts.",
              path: ["units", indexUnite, "quizzes", indexQuiz, "questions"],
            });
          }
          vus.add(question.id);
          identifiantsQuestions.add(`${quiz.id}:${question.id}`);
        }
      });
      if (identifiantsQuestions.size !== 100) {
        ctx.addIssue({
          code: "custom",
          message: "Une unité porte 100 questions distinctes.",
          path: ["units", indexUnite],
        });
      }
    }
  });

export type ChapterFile = z.infer<typeof chapterSchema>;
export type QuizQuestion = z.infer<typeof questionSchema>;

export const answerSchema = z.object({
  matchingPairs: z.record(z.string(), z.string()).optional(),
  questionId: z.string().min(1).max(20),
  selectedIndexes: z.array(z.number().int().nonnegative()).max(6).default([]),
  textAnswer: z.string().max(200).optional(),
});

export type SubmittedAnswer = z.infer<typeof answerSchema>;

export type PublicQuestion = {
  id: string;
  matchingLeft?: string[];
  matchingRight?: string[];
  media?: QuestionMedia;
  options: string[];
  question: string;
  type: QuizQuestion["type"];
};

export type PublicQuiz = {
  chapterTitle: string;
  id: string;
  questions: PublicQuestion[];
  subjectLabel: string;
  title: string;
  unitTitle: string;
};

/** Retire la correction : le navigateur ne la reçoit qu'après l'envoi des réponses. */
export function versQuizPublic(quiz: {
  chapterTitle: string;
  id: string;
  questions: QuizQuestion[];
  subjectLabel: string;
  title: string;
  unitTitle: string;
}): PublicQuiz {
  return {
    chapterTitle: quiz.chapterTitle,
    id: quiz.id,
    questions: quiz.questions.map((question) => {
      const publicQ: PublicQuestion = {
        id: question.id,
        options: question.options,
        question: question.question,
        type: question.type,
      };
      if (question.media) {
        publicQ.media = question.media;
      }
      if (question.type === "matching" && question.pairs) {
        publicQ.matchingLeft = question.pairs.map((p) => p.left);
        // Ordre déterministe différent pour éviter de révéler les paires 1:1
        publicQ.matchingRight = [...question.pairs]
          .map((p) => p.right)
          .sort((a, b) => a.localeCompare(b, "fr"));
      }
      return publicQ;
    }),
    subjectLabel: quiz.subjectLabel,
    title: quiz.title,
    unitTitle: quiz.unitTitle,
  };
}
