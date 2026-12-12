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

  it("C-06 : audio.ts, images.ts et apps/site/lib/tiers.ts ne contiennent aucune sous-requête IN (SELECT email|username)", () => {
    for (const file of ["audio.ts", "images.ts", "apps/site/lib/tiers.ts"]) {
      const code = codeOnly(file);
      expect(code, file).not.toContain("IN (SELECT username");
      expect(code, file).not.toContain("IN (SELECT email");
      expect(code, file).not.toMatch(
        /IN\s*\(\s*SELECT\s+(?:id|email|username)/i
      );
    }

    // Contrôle audio.ts / images.ts : seul users.id canonique est autorisé
    // hors drapeau CHAT_OWNER_LEGACY_MATCH.
    for (const file of ["audio.ts", "images.ts"]) {
      const code = codeOnly(file);
      expect(code, file).toContain("legacyIdentityMatchEnabled");
      expect(code, file).toContain("resolveReadOwnerIds");
    }
  });
});

describe("C-05 — Résolution IP fail-closed unifiée (config.ts et apps/site)", () => {
  it("apps/site et config.ts rejettent les entrées XFF malformées et appliquent TRUSTED_PROXY_COUNT", async () => {
    const { getClientIp: hostGetClientIp } = await import(
      "@/lib/net/client-ip"
    );
    const { getClientIp: siteGetClientIp } = await import(
      "../../apps/site/lib/client-ip"
    );

    const makeHeaders = (map: Record<string, string>) => ({
      get: (name: string) => map[name.toLowerCase()] ?? null,
    });

    // Trafic légitime derrière 1 proxy : identique entre hôte, apps/site et config.ts
    const legit = makeHeaders({ "x-forwarded-for": "6.6.6.6, 198.51.100.7" });
    expect(hostGetClientIp(legit, 1)).toBe("198.51.100.7");
    expect(siteGetClientIp(legit, 1)).toBe("198.51.100.7");

    // En-tête partiellement forgé/invalide -> rejet complet et repli sur x-real-ip / unknown
    const poisoned = makeHeaders({
      "x-forwarded-for": "evil-spoof, 198.51.100.7",
      "x-real-ip": "203.0.113.9",
    });
    expect(hostGetClientIp(poisoned, 1)).toBe("203.0.113.9");
    expect(siteGetClientIp(poisoned, 1)).toBe("203.0.113.9");

    // Plusieurs proxys de confiance (TRUSTED_PROXY_COUNT=2)
    const twoProxies = makeHeaders({
      "x-forwarded-for": "1.1.1.1, 198.51.100.42, 10.0.0.1",
    });
    expect(hostGetClientIp(twoProxies, 2)).toBe("198.51.100.42");
    expect(siteGetClientIp(twoProxies, 2)).toBe("198.51.100.42");

    // Zéro .split(',')[0] sur x-forwarded-for dans apps/site et config.ts
    for (const file of [
      "config.ts",
      "apps/site/lib/bearer-auth.ts",
      "apps/site/lib/openai-auth.ts",
      "apps/site/app/api/v1/web/search/route.ts",
      "apps/site/app/api/v1/devices/route.ts",
      "apps/site/app/api/v1/devices/[id]/route.ts",
    ]) {
      const code = codeOnly(file);
      expect(code, file).not.toMatch(
        /x-forwarded-for[\s\S]{0,60}\.split\s*\(\s*['"],['"]\s*\)\s*\[\s*0\s*\]/
      );
    }
  });
});
