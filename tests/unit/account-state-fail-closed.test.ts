import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Une panne Neon rendait l'état du compte INCONNU. Ce verdict ne doit jamais
// être mémorisé (une panne passagère serait figée) ni transformé en
// autorisation (un compte banni gardait l'accès).

vi.mock("server-only", () => ({}));

let queryCount = 0;

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => undefined,
  getRawClient: () =>
    Object.assign(() => {
      queryCount += 1;
      throw new Error("base indisponible");
    }, {}),
}));

vi.mock("@/lib/auth/session-revocation", () => ({
  publishAccountStateInRedis: async () => false,
  readAccountStateFromRedis: async () => ({ status: "miss" as const }),
  revokeUserSessionsInRedis: async () => false,
}));

import {
  evaluateSessionAuthority,
  loadAccountState,
} from "@/lib/auth/account-state";

describe("état de compte indisponible (M-05)", () => {
  beforeEach(() => {
    queryCount = 0;
    // `readAccountState` court-circuite en VITEST hermétique : on force le
    // chemin base pour que la panne simulée soit réellement exercée.
    process.env.TEST_WITH_REAL_DB = "1";
  });

  afterEach(() => {
    delete process.env.TEST_WITH_REAL_DB;
  });

  it("ne met JAMAIS en cache une indisponibilité", async () => {
    const first = await loadAccountState("user-1");
    const second = await loadAccountState("user-1");
    expect(first.status).toBe("unavailable");
    expect(second.status).toBe("unavailable");
    expect(queryCount).toBe(2);
  });

  it("rend un verdict `unavailable`, jamais `ok`", async () => {
    await expect(
      evaluateSessionAuthority({ tokenVersion: 0, userId: "user-1" })
    ).resolves.toBe("unavailable");
  });
});
