/**
 * Frontière d'identité : un pseudonyme numérique est refusé, et l'e-mail /
 * le pseudonyme ne sont des variantes de LECTURE que sous le drapeau legacy.
 * Les requêtes listées par BUG-C01 ne doivent plus résoudre un propriétaire
 * par sous-requête polymorphe.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => undefined,
  getRawClient: () => null,
}));

import {
  legacyIdentityMatchEnabled,
  readIdentityCandidates,
  USERNAME_PATTERN,
} from "@/lib/auth/identity-scope";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function codeOnly(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)\/\/[^\n]*/g, " ");
}

afterEach(() => {
  delete process.env.CHAT_OWNER_LEGACY_MATCH;
});

describe("pseudonyme", () => {
  it("refuse un pseudonyme purement numérique", () => {
    expect(USERNAME_PATTERN.test("42")).toBe(false);
    expect(USERNAME_PATTERN.test("007")).toBe(false);
    expect(USERNAME_PATTERN.test("1234567890")).toBe(false);
  });

  it("accepte les pseudonymes qui contiennent une lettre ou un _", () => {
    expect(USERNAME_PATTERN.test("ab")).toBe(true);
    expect(USERNAME_PATTERN.test("42a")).toBe(true);
    expect(USERNAME_PATTERN.test("test_user")).toBe(true);
    expect(USERNAME_PATTERN.test("_42")).toBe(true);
  });
});

describe("variantes d'identité en lecture", () => {
  it("ne retient que l'ID canonique par défaut", () => {
    delete process.env.CHAT_OWNER_LEGACY_MATCH;
    expect(legacyIdentityMatchEnabled()).toBe(false);
    expect(
      readIdentityCandidates({
        email: "victime@x.fr",
        userId: "1000",
        username: "victime",
      })
    ).toEqual(["1000"]);
  });

  it("ajoute e-mail et pseudonyme uniquement sous CHAT_OWNER_LEGACY_MATCH=true", () => {
    process.env.CHAT_OWNER_LEGACY_MATCH = "true";
    expect(legacyIdentityMatchEnabled()).toBe(true);
    expect(
      readIdentityCandidates({
        email: "victime@x.fr",
        userId: "1000",
        username: "victime",
      })
    ).toEqual(["1000", "victime@x.fr", "victime"]);
  });
});

describe("BUG-C01 — plus de résolution polymorphe sur les routes sensibles", () => {
  it("GET /api-keys ne résout plus l'identité par username/email", () => {
    const code = codeOnly("auth.ts");
    const apiKeys = code.slice(code.indexOf('app.get("/api-keys"'));
    expect(apiKeys).not.toContain("IN (SELECT username");
    expect(apiKeys).not.toContain("IN (SELECT email");
    expect(apiKeys).toContain("JOIN users u ON k.user_id = u.id::text");
    expect(apiKeys).toMatch(/WHERE k\.user_id = \$\{userId\}::text/);
  });

  it("handleGetFiles / handleGetStorage ne listent que user_id canonique", () => {
    for (const file of [
      "storage.ts",
      "lib/vibe/server/api/backend/storage.ts",
    ]) {
      const code = codeOnly(file);
      expect(code, file).not.toContain("IN (SELECT username");
      expect(code, file).not.toContain("IN (SELECT email");
      expect(code, file).toMatch(/WHERE user_id = \$\{userId\}::text/);
    }
  });

  it("getUserQuotaBoost ne retient que l'ID canonique (ou 'all')", () => {
    const code = codeOnly("config.ts");
    const boost = code.slice(
      code.indexOf("export async function getUserQuotaBoost")
    );
    const body = boost.slice(0, boost.indexOf("// Limites quotidiennes"));
    expect(body).not.toContain("IN (SELECT");
    expect(body).not.toContain("SELECT email FROM users");
    expect(body).toContain("user_id = ANY(");
  });

  it("verifyToken ordonne explicitement la résolution d'identité", () => {
    const code = codeOnly("config.ts");
    const verify = code.slice(
      code.indexOf("export async function verifyToken")
    );
    expect(verify).toMatch(/ORDER BY \(id::text = \$\{subject\}::text\) DESC/);
  });
});
