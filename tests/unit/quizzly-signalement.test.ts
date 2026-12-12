import { beforeEach, describe, expect, it, vi } from "vitest";

// BUG-L16 : chaque POST valide insérait un signalement, sans limite ni
// déduplication. La route doit répondre 429 au-delà du budget et 409 pour un
// second signalement identique (aucune ligne supplémentaire en base).

const { enregistrerSignalementMock, enforceRateLimitMock } = vi.hoisted(() => ({
  enregistrerSignalementMock: vi.fn(
    async (): Promise<{ doublon: boolean }> => ({ doublon: false })
  ),
  enforceRateLimitMock: vi.fn(async (): Promise<Response | null> => null),
}));

vi.mock("@/lib/api/rate-limit", () => ({
  enforceApiRateLimit: enforceRateLimitMock,
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    user: { email: "eleve@test.local", username: "eleve" },
    userId: "user-1",
  }),
}));

vi.mock("@/lib/quizzly/http", () => ({
  origineConfiance: () => true,
}));

vi.mock("@/lib/quizzly/load", () => ({
  analyserIdentifiantQuiz: () => ({ fichier: "01", unite: "u1" }),
  obtenirQuiz: async () => ({
    chapterTitle: "Chapitre",
    id: "college-5e-maths-01",
    questions: [
      {
        id: "q1",
        options: ["A", "B"],
        question: "Question de test ?",
      },
    ],
    subjectId: "maths",
    subjectLabel: "Mathématiques",
    title: "Quiz de test",
    unitTitle: "Unité 1",
    year: "5e",
  }),
}));

vi.mock("@/lib/quizzly/queries", () => ({
  enregistrerSignalement: enregistrerSignalementMock,
}));

import { POST } from "@/app/(chat)/api/quizzly/signalement/route";

function makeRequest() {
  return new Request("https://test.local/api/quizzly/signalement", {
    body: JSON.stringify({
      message: "La réponse me semble fausse.",
      questionId: "q1",
      quizId: "college-5e-maths-01",
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
}

describe("Signalement Quizzly — anti-flood (BUG-L16)", () => {
  beforeEach(() => {
    enforceRateLimitMock.mockReset();
    enforceRateLimitMock.mockResolvedValue(null);
    enregistrerSignalementMock.mockReset();
    enregistrerSignalementMock.mockResolvedValue({ doublon: false });
  });

  it("renvoie 429 quand le budget de signalements est dépassé", async () => {
    enforceRateLimitMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "rate_limited" }), {
        headers: { "Retry-After": "60" },
        status: 429,
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(enregistrerSignalementMock).not.toHaveBeenCalled();
  });

  it("refuse un second signalement identique sans insérer de doublon", async () => {
    enregistrerSignalementMock.mockResolvedValueOnce({ doublon: true });

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);
    expect(enregistrerSignalementMock).toHaveBeenCalledTimes(1);
    const body = (await response.json()) as { message: string };
    expect(body.message).toContain("déjà signalé");
  });

  it("accepte un premier signalement", async () => {
    enregistrerSignalementMock.mockResolvedValueOnce({ doublon: false });

    const response = await POST(makeRequest());

    expect(response.status).toBe(201);
    expect(enregistrerSignalementMock).toHaveBeenCalledTimes(1);
  });
});
