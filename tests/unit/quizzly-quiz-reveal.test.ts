import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// BUG-M07 : `preview: true` renvoyait `expectedIndexes` sans passer par
// `traiterReponseQuestion` — donc sans enregistrer la tentative ni débiter de
// cœur. Le test verrouille les deux moitiés du contrat : le schéma refuse
// l'option, et la révélation normale passe bien par le débit.

const { traiterReponseQuestionMock, soumettreQuizMock } = vi.hoisted(() => ({
  soumettreQuizMock: vi.fn(),
  traiterReponseQuestionMock: vi.fn(async () => ({
    gameOver: false,
    hearts: 4,
  })),
}));

const QUIZ = {
  chapterTitle: "Chapitre test",
  id: "1ere/maths/03/q01",
  questions: [
    {
      correctAnswers: [1],
      explanation: "La bonne réponse est B.",
      id: "q1",
      options: ["A", "B", "C", "D"],
      question: "Question de test ?",
      type: "single_choice" as const,
    },
  ],
  subjectLabel: "Mathématiques",
  title: "Quiz de test",
  unitTitle: "Unité 1",
};

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    user: {
      email: "eleve@test.local",
      id: "user-1",
      tier: "Free",
      username: "eleve",
    },
    userId: "user-1",
  }),
}));

vi.mock("@/lib/quizzly/http", () => ({
  origineConfiance: () => true,
}));

vi.mock("@/lib/quizzly/load", () => ({
  analyserIdentifiantQuiz: () => null,
  obtenirIndex: async () => ({}),
  obtenirQuiz: async () => QUIZ,
  precedentQuiz: () => null,
}));

vi.mock("@/lib/quizzly/queries", () => ({
  lireSelectionMatiereProfil: async () => ({
    schoolYear: "1ere",
    subjects: [],
  }),
  ouvrirOuReprendreTentative: async () => ({
    attemptId: "11111111-1111-4111-8111-111111111111",
    revealedAnswers: {},
  }),
  progressionPasse: async () => new Set<string>(),
  soumettreQuiz: soumettreQuizMock,
  traiterReponseQuestion: traiterReponseQuestionMock,
}));

import { POST } from "@/app/(chat)/api/quizzly/quiz/[...quizId]/route";

function post(body: unknown) {
  return POST(
    new NextRequest("https://test.local/api/quizzly/quiz/1ere/maths/03/q01", {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      method: "POST",
    }),
    { params: Promise.resolve({ quizId: ["1ere", "maths", "03", "q01"] }) }
  );
}

beforeEach(() => {
  traiterReponseQuestionMock.mockClear();
  soumettreQuizMock.mockClear();
});

describe("POST /api/quizzly/quiz — révélation", () => {
  it("refuse `preview: true` sans révéler la correction", async () => {
    const res = await post({
      phase: "reveal",
      preview: true,
      questionId: "q1",
      selectedIndexes: [1],
    });

    expect(res.status).toBe(400);
    expect(traiterReponseQuestionMock).not.toHaveBeenCalled();
    const body = (await res.json()) as { message?: string };
    expect(body.message ?? "").not.toContain("expectedIndexes");
  });

  it("révèle la correction uniquement après le débit éventuel du cœur", async () => {
    const res = await post({
      phase: "reveal",
      questionId: "q1",
      selectedIndexes: [1],
    });

    expect(res.status).toBe(200);
    expect(traiterReponseQuestionMock).toHaveBeenCalledTimes(1);
    expect(traiterReponseQuestionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        correct: true,
        quiz: QUIZ,
        userId: "user-1",
      })
    );
    const body = (await res.json()) as {
      expectedIndexes: number[];
      hearts: number;
    };
    expect(body.expectedIndexes).toEqual([1]);
    expect(body.hearts).toBe(4);
  });

  it("débite un cœur quand la réponse est fausse", async () => {
    traiterReponseQuestionMock.mockResolvedValueOnce({
      gameOver: false,
      hearts: 3,
    });

    const res = await post({
      phase: "reveal",
      questionId: "q1",
      selectedIndexes: [0],
    });

    expect(traiterReponseQuestionMock).toHaveBeenCalledWith(
      expect.objectContaining({ correct: false })
    );
    expect((await res.json()) as { hearts: number }).toMatchObject({
      hearts: 3,
    });
  });
});
