import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { mockLimitRow, mockInsert, mockCheckKeyedRateLimit } = vi.hoisted(
  () => ({
    mockCheckKeyedRateLimit: vi.fn(),
    mockInsert: vi.fn(() => ({
      values: () => ({ onConflictDoNothing: async () => undefined }),
    })),
    mockLimitRow: vi.fn(),
  })
);

vi.mock("@/lib/db/queries", () => ({
  dbReady: async () => {},
  getDb: () => ({
    insert: mockInsert,
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mockLimitRow,
        }),
      }),
    }),
  }),
  getRawClient: () => null,
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({ userId: "42" }),
}));

vi.mock("@/lib/quizzly/http", () => ({
  origineConfiance: () => true,
}));

vi.mock("@/lib/ratelimit", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/ratelimit")>();
  return {
    ...original,
    checkKeyedRateLimit: mockCheckKeyedRateLimit,
  };
});

import { POST as postAmis } from "@/app/(chat)/api/quizzly/amis/route";
import { POST as postClasse } from "@/app/(chat)/api/quizzly/classe/route";
import {
  genererCodeClasse,
  rejoindreClasse,
} from "@/lib/quizzly/classroom-queries";
import {
  genererCodeInvite,
  rejoindreLiguePrivee,
} from "@/lib/quizzly/social-queries";
import { RateLimitUnavailableError } from "@/lib/ratelimit";

const ROOT = path.resolve(process.cwd());

describe("Audit 3.1.1 — Quizzly invites (C-13)", () => {
  beforeEach(() => {
    mockLimitRow.mockReset();
    mockInsert.mockClear();
    mockCheckKeyedRateLimit.mockReset();
    mockCheckKeyedRateLimit.mockResolvedValue({ allowed: true });
  });

  it("refuse les codes hérités avec inviteExpiresAt NULL ou expirés avec un message générique identique", async () => {
    // Code introuvable
    mockLimitRow.mockResolvedValueOnce([]);
    const missingClass = await rejoindreClasse("42", "CLS-INCONNU");
    // Code hérité NULL
    mockLimitRow.mockResolvedValueOnce([{ id: "c1", inviteExpiresAt: null }]);
    const nullClass = await rejoindreClasse("42", "CLS-ANCIEN");
    // Code expiré
    mockLimitRow.mockResolvedValueOnce([
      { id: "c1", inviteExpiresAt: new Date(Date.now() - 10_000) },
    ]);
    const expiredClass = await rejoindreClasse("42", "CLS-EXPIRE");

    expect(missingClass.ok).toBe(false);
    expect(nullClass).toEqual(missingClass);
    expect(expiredClass).toEqual(missingClass);
    expect(mockInsert).not.toHaveBeenCalled();

    mockLimitRow.mockResolvedValueOnce([]);
    const missingLeague = await rejoindreLiguePrivee("42", "LGP-INCONNU");
    mockLimitRow.mockResolvedValueOnce([{ id: "l1", inviteExpiresAt: null }]);
    const nullLeague = await rejoindreLiguePrivee("42", "LGP-ANCIEN");
    expect(missingLeague.ok).toBe(false);
    expect(nullLeague).toEqual(missingLeague);

    // Code valide futur accepté
    mockLimitRow.mockResolvedValueOnce([
      { id: "c-ok", inviteExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const okClass = await rejoindreClasse("42", genererCodeClasse());
    expect(okClass).toEqual({ classroomId: "c-ok", ok: true });
    expect(mockInsert).toHaveBeenCalledTimes(1);
  });

  it("génère 100 bits d'entropie et accompagne le schéma de la migration 0137 idempotente", () => {
    expect(genererCodeClasse()).toMatch(/^CLS-[A-HJ-NP-Z2-9]{20}$/);
    expect(genererCodeInvite("LGP")).toMatch(/^LGP-[A-HJ-NP-Z2-9]{20}$/);
    const sql = readFileSync(
      path.join(ROOT, "lib/db/migrations/0137_quizzly_invite_hardening.sql"),
      "utf8"
    );
    expect(sql).toContain("TYPE varchar(32)");
    expect(sql).toContain('WHERE "inviteExpiresAt" IS NULL');
  });

  it("applique des limites compte + IP + hash du code avec Retry-After (429) et échec fermé (503)", async () => {
    mockCheckKeyedRateLimit
      .mockResolvedValueOnce({ allowed: true })
      .mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 120 })
      .mockResolvedValueOnce({ allowed: true });

    const req429 = new Request(
      "https://mai-officiel.vercel.app/api/quizzly/classe",
      {
        body: JSON.stringify({
          action: "join",
          inviteCode: genererCodeClasse(),
        }),
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        method: "POST",
      }
    );
    const res429 = await postClasse(req429);
    expect(res429.status).toBe(429);
    expect(res429.headers.get("Retry-After")).toBe("120");
    expect(mockCheckKeyedRateLimit).toHaveBeenCalledTimes(3);

    mockCheckKeyedRateLimit.mockReset();
    mockCheckKeyedRateLimit.mockRejectedValue(new RateLimitUnavailableError());
    const req503 = new Request(
      "https://mai-officiel.vercel.app/api/quizzly/amis",
      {
        body: JSON.stringify({
          action: "join_league",
          inviteCode: genererCodeInvite("LGP"),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }
    );
    const res503 = await postAmis(req503);
    expect(res503.status).toBe(503);
  });
});
