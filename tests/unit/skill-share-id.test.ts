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

  it("la route de partage et toPublicSkillDto excluent userId et champs privés", async () => {
    const { toPublicSkillDto } = await import("@/lib/db/queries/skills");
    const rawRow = {
      color: "#6366f1",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      description: "Description publique",
      icon: "sparkles",
      id: "skill-1",
      instructions: "Instructions publiques",
      isEnabled: true,
      isPublic: true,
      lastUsedAt: new Date("2026-01-02T00:00:00Z"),
      mcpServerIds: ["mcp-secret-uuid"],
      mcpToolFilter: { "mcp-secret-uuid": ["tool_a"] },
      name: "Skill public",
      parameters: [],
      pinned: true,
      shareId: "share-token-1234567890",
      tags: ["demo"],
      templateId: "tpl-1",
      tools: ["webSearch"],
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      usageCount: 42,
      userId: "legacy-email@example.com",
      version: "v2",
    };

    const dto = toPublicSkillDto(rawRow) as Record<string, unknown>;
    expect(dto.name).toBe("Skill public");
    expect(dto.instructions).toBe("Instructions publiques");
    expect(dto).not.toHaveProperty("userId");
    expect(dto).not.toHaveProperty("mcpServerIds");
    expect(dto).not.toHaveProperty("mcpToolFilter");
    expect(dto).not.toHaveProperty("templateId");
    expect(dto).not.toHaveProperty("pinned");
    expect(dto).not.toHaveProperty("usageCount");

    const queries = await import("@/lib/db/queries");
    vi.mocked(queries.getPublicSkillByShareId).mockResolvedValue(
      rawRow as never
    );
    const { GET } = await import(
      "@/app/(chat)/api/skills/share/[shareId]/route"
    );
    const response = await GET(
      new Request("http://localhost/api/skills/share/share-token-1234567890"),
      {
        params: Promise.resolve({ shareId: "share-token-1234567890" }),
      }
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.name).toBe("Skill public");
    expect(body).not.toHaveProperty("userId");
    expect(body).not.toHaveProperty("mcpServerIds");
    expect(body).not.toHaveProperty("mcpToolFilter");
    expect(body).not.toHaveProperty("templateId");
  });
});
