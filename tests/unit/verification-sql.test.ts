import { beforeEach, describe, expect, it, vi } from "vitest";

// Non-régression : le client `postgres` retourné par `getRawClient()` est
// partagé avec `drizzle(client)`, qui altère la sérialisation des objets
// `Date`. Passer une instance `Date` brute dans un gabarit SQL lève
// `TypeError [ERR_INVALID_ARG_TYPE]` au runtime et fait échouer la connexion.

vi.mock("server-only", () => ({}));

const recordedParams: unknown[][] = [];
let nextRows: unknown[][] = [];

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn().mockResolvedValue(undefined),
  getRawClient:
    () =>
    (_strings: TemplateStringsArray, ...values: unknown[]) => {
      recordedParams.push(values);
      return Promise.resolve(nextRows.shift() ?? []);
    },
}));

import {
  generateVerificationCode,
  regenerateVerificationCode,
  verifyVerificationCode,
} from "@/lib/auth/verification";

function assertNoRawDateParam() {
  for (const params of recordedParams) {
    for (const value of params) {
      expect(value).not.toBeInstanceOf(Date);
    }
  }
}

describe("verification : pas d'instance Date brute dans getRawClient()", () => {
  beforeEach(() => {
    process.env.OTP_HMAC_SECRET = "otp-test-secret-at-least-32-bytes!";
    recordedParams.length = 0;
    nextRows = [];
  });

  it("generateVerificationCode stocke une empreinte, jamais le code", async () => {
    const code = await generateVerificationCode("a@b.fr", "login");
    expect(code).toMatch(/^\d{6}$/);
    expect(recordedParams.length).toBe(1);
    assertNoRawDateParam();
    // Le code en clair ne doit apparaître dans AUCUN paramètre SQL : un dump
    // de base exposait tous les OTP actifs.
    const stored = String(recordedParams[0][2]);
    expect(stored).not.toBe(code);
    expect(stored).toMatch(/^[a-f0-9]{64}$/);
  });

  it("verifyVerificationCode compare l'empreinte, jamais le code", async () => {
    nextRows = [[], [{ attempts: 1 }]];
    await verifyVerificationCode("a@b.fr", "123456", "login");
    // Ordre du gabarit : email, empreinte, action, expiration.
    const digest = String(recordedParams[0][1]);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe("123456");
  });

  it("regenerateVerificationCode sérialise expires_at en chaîne ISO", async () => {
    nextRows = [
      [{ attempts: 0, expires_at: new Date(Date.now() + 300_000) }],
      [{ email: "a@b.fr" }],
    ];
    const res = await regenerateVerificationCode("a@b.fr", "login");
    expect(res?.code).toMatch(/^\d{6}$/);
    assertNoRawDateParam();
  });

  it("verifyVerificationCode sérialise now en chaîne ISO", async () => {
    nextRows = [[], [{ attempts: 1 }]];
    const ok = await verifyVerificationCode("a@b.fr", "000000", "login");
    expect(ok).toBe(false);
    assertNoRawDateParam();
  });
});
