import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => true,
  getRawClient: () => {
    const sql = async () => [{ is_blocked: false, token_version: 0 }];
    return sql;
  },
}));

vi.mock("@/lib/auth/session-revocation", () => ({
  publishAccountStateInRedis: async () => false,
  readAccountStateFromRedis: async () => ({ status: "miss" as const }),
  revokeUserSessionsInRedis: async () => {},
}));

import {
  evaluateSessionAuthority,
  invalidateAccountState,
} from "@/lib/auth/account-state";

describe("I-02 — evaluateSessionAuthority et resolveUserFromDb refusent tout `ver` non numérique", () => {
  const prevRealDb = process.env.TEST_WITH_REAL_DB;

  beforeEach(() => {
    process.env.TEST_WITH_REAL_DB = "1";
    invalidateAccountState("u-1");
  });

  afterEach(() => {
    if (prevRealDb === undefined) {
      delete process.env.TEST_WITH_REAL_DB;
    } else {
      process.env.TEST_WITH_REAL_DB = prevRealDb;
    }
  });

  it("refuse `ver` non numérique, négatif, décimal ou null (fail-closed)", async () => {
    for (const badVer of ["abc", -1, 1.5, Number.NaN, null]) {
      const verdict = await evaluateSessionAuthority({
        tokenVersion: badVer as unknown as number,
        userId: "u-1",
      });
      expect(verdict).toBe("refused");
    }
  });

  it("accepte uniquement `ver` entier >= 0 concordant (ou absent = 0)", async () => {
    expect(
      await evaluateSessionAuthority({ tokenVersion: 0, userId: "u-1" })
    ).toBe("ok");
    expect(
      await evaluateSessionAuthority({ tokenVersion: undefined, userId: "u-1" })
    ).toBe("ok");
  });

  it("session.ts ne contient plus le repli mort post-resolveUserFromApi et refuse `ver` non entier", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "lib/auth/session.ts"),
      "utf8"
    );
    expect(src).not.toContain("CACHE_LOCAL_FALLBACK_TTL_MS");
    expect(src).toContain("!Number.isInteger(rawVer)");
  });
});
