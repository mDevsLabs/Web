import { describe, expect, it, vi } from "vitest";

/**
 * Le `shareId` d'un Skill est un lien public : il doit être imprévisible et
 * désigner un seul Skill. `Math.random().toString(36)` n'offrait qu'environ
 * 41 bits observables — un lien énumérable, valable indéfiniment.
 */

const where = vi.fn(async () => [] as unknown[]);
const from = vi.fn(() => ({ where }));
const select = vi.fn(() => ({ from }));

vi.mock("@/lib/db/queries/connection", () => ({
  getDb: vi.fn(),
  getHttpDb: vi.fn(() => ({ select })),
}));

vi.mock("@/lib/db/queries", () => ({
  getPublicSkillByShareId: vi.fn(),
}));

describe("Skill.shareId — génération cryptographique", () => {
  it("produit au moins 22 caractères base64url (128 bits)", async () => {
    const { generateSkillShareId } = await import("@/lib/db/queries/skills");
    const shareId = generateSkillShareId();
    expect(shareId.length).toBeGreaterThanOrEqual(22);
    expect(shareId).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("ne répète jamais deux générations successives", async () => {
    const { generateSkillShareId } = await import("@/lib/db/queries/skills");
    const generated = new Set(
      Array.from({ length: 500 }, () => generateSkillShareId())
    );
    expect(generated.size).toBe(500);
  });
});

describe("Skill partagé — un jeton absent ou privé renvoie null / 404", () => {
  it("la requête publique renvoie null quand aucune ligne ne correspond", async () => {
    const { getPublicSkillByShareId } = await import("@/lib/db/queries/skills");
    await expect(getPublicSkillByShareId({ shareId: "inconnu" })).resolves.toBe(
      null
    );
  });

  it("la route de partage répond 404 sur un shareId introuvable ou privé", async () => {
    const queries = await import("@/lib/db/queries");
    vi.mocked(queries.getPublicSkillByShareId).mockResolvedValue(null);
    const { GET } = await import(
      "@/app/(chat)/api/skills/share/[shareId]/route"
    );

    const response = await GET(
      new Request("http://localhost/api/skills/share/x"),
      {
        params: Promise.resolve({ shareId: "x" }),
      }
    );
    expect(response.status).toBe(404);
  });
});
