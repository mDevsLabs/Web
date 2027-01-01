import { beforeEach, describe, expect, it, vi } from "vitest";
import { findSqlState, isUniqueViolationError } from "@/lib/errors";
import { SKILL_TEMPLATE_LIST } from "@/lib/skill-templates/catalog";

const {
  createSkillMock,
  deleteSkillMock,
  getMcpServersByUserIdMock,
  getSkillByTemplateIdMock,
  getSkillsByUserIdMock,
} = vi.hoisted(() => ({
  createSkillMock: vi.fn(),
  deleteSkillMock: vi.fn(),
  getMcpServersByUserIdMock: vi.fn(async () => []),
  getSkillByTemplateIdMock: vi.fn(),
  getSkillsByUserIdMock: vi.fn(async () => []),
}));

vi.mock("@/lib/db/queries", () => ({
  createSkill: createSkillMock,
  deleteSkill: deleteSkillMock,
  getMcpServersByUserId: getMcpServersByUserIdMock,
  getSkillByTemplateId: getSkillByTemplateIdMock,
  getSkillsByUserId: getSkillsByUserIdMock,
}));

import { installSkillTemplate } from "@/lib/skill-templates/install";

describe("Installation idempotente des modèles de Skills", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMcpServersByUserIdMock.mockResolvedValue([]);
    getSkillsByUserIdMock.mockResolvedValue([]);
  });

  it("remonte les SQLSTATE encapsulés par DrizzleQueryError (.cause.code)", () => {
    const wrapped = Object.assign(new Error("Failed query"), {
      cause: Object.assign(new Error("duplicate key"), { code: "23505" }),
    });
    expect(findSqlState(wrapped)).toBe("23505");
    expect(isUniqueViolationError(wrapped)).toBe(true);
    expect(isUniqueViolationError(new Error("network timeout"))).toBe(false);
  });

  it("traite une collision 23505 encapsulée comme déjà installé", async () => {
    const template =
      SKILL_TEMPLATE_LIST.find((t) => t.minTier === "free") ??
      SKILL_TEMPLATE_LIST[0];
    const existingRow = {
      id: "skill-1",
      userId: "user-1",
      name: template.name,
      templateId: template.id,
      isEnabled: true,
    };

    getSkillByTemplateIdMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingRow);

    createSkillMock.mockRejectedValueOnce(
      Object.assign(new Error("Failed query"), {
        cause: Object.assign(
          new Error(
            'duplicate key value violates unique constraint "Skill_userId_templateId_key"'
          ),
          { code: "23505" }
        ),
      })
    );

    const result = await installSkillTemplate({
      templateId: template.id,
      tier: "max",
      userId: "user-1",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.alreadyInstalled).toBe(true);
      expect(result.skill).toEqual(existingRow);
    }
  });
});
