/**
 * Verrous statiques et unitaires du lot de durcissement d'authentification.
 *
 * Ces assertions ne remplacent pas des tests d'intégration, mais elles
 * empêchent une régression silencieuse : réintroduire une résolution
 * e-mail/pseudo hors drapeau, persister le JWT dans le navigateur ou retirer
 * une révocation ne casse aucun autre test.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readMaiJwtSecret } from "@/lib/auth/jwt-secret";
import {
  BCRYPT_ROUNDS,
  BCRYPT_TIMING_EQUALIZER_HASH,
  bcryptCostOfHash,
} from "@/lib/auth/password-hashing";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function codeOnly(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)\/\/[^\n]*/g, " ");
}

function source(file: string): string {
  return readFileSync(path.join(ROOT, file), "utf8");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("E-01 — l'ID exact gagne sur l'e-mail hérité", () => {
  it("session.ts trie l'ID canonique en PREMIER et garde le drapeau legacy", () => {
    const code = codeOnly("lib/auth/session.ts");
    expect(code).toMatch(/ORDER BY\s+\(id::text = \$\{exactId\}::text\) DESC/);
    expect(code).toContain("legacyIdentityMatchEnabled");
  });

  it("account-state.ts et l'identité Vibe appliquent la même priorité", () => {
    for (const file of [
      "lib/auth/account-state.ts",
      "lib/vibe/server/identity.ts",
    ]) {
      const code = codeOnly(file);
      expect(code, file).toMatch(
        /ORDER BY \(id::text = \$\{\w+\}(?:::text)?\) DESC/
      );
      expect(code, file).toContain("legacyIdentityMatchEnabled");
    }
  });

  it("le forfait ne se résout plus que par `users.id`", () => {
    const code = codeOnly("lib/db/users.ts");
    // `resolveUserIdByEmail` sert uniquement au pont Vibe -> notifications ;
    // la résolution de forfait (`TIER_LOOKUP_SQL` / `queryPersistedTier`) ne
    // doit jamais comparer ni e-mail ni pseudonyme.
    const tierLookup = code.slice(
      code.indexOf("TIER_LOOKUP_SQL"),
      code.indexOf("export async function resolveUserIdByEmail")
    );
    expect(tierLookup).toContain("WHERE id::text = $1::text");
    expect(tierLookup).not.toMatch(/LOWER\(email\) = LOWER\(\$1::text\)/);
    expect(tierLookup).not.toMatch(/LOWER\(username\) = LOWER\(\$1::text\)/);
  });
});

describe("M-08 — l'égaliseur bcrypt partage le coût du hachage", () => {
  it("déclare le même coût que BCRYPT_ROUNDS", () => {
    expect(bcryptCostOfHash(BCRYPT_TIMING_EQUALIZER_HASH)).toBe(BCRYPT_ROUNDS);
  });
});

describe("M-07 — secret JWT centralisé, fail-closed en production", () => {
  it("refuse un secret trop court", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", "trop-court");
    expect(readMaiJwtSecret()).toBeNull();
  });

  it("refuse le repli JWT_SECRET en production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", "");
    vi.stubEnv("JWT_SECRET", "secret-generique-de-32-octets-ou-plus!!");
    expect(readMaiJwtSecret()).toBeNull();
  });

  it("accepte MAI_JWT_SECRET d'au moins 32 octets", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAI_JWT_SECRET", "secret-de-session-de-32-octets-min!!");
    expect(readMaiJwtSecret()).not.toBeNull();
  });
});

describe("E-02 — aucun JWT de session dans le navigateur", () => {
  it("le client Vibe n'écrit plus `vibe_jwt_token`", () => {
    const code = source("lib/vibe/services/api/base.ts");
    expect(code).not.toContain('AppStorage.setItem("vibe_jwt_token"');
    expect(code).not.toContain("public static setToken");
    expect(code).not.toContain("public static getToken");
  });

  it("le layout ne transmet plus le cookie au client", () => {
    const layout = codeOnly("app/(chat)/vibe/layout.tsx");
    expect(layout).not.toContain("sessionToken={sessionToken}");
    const app = codeOnly("components/vibe/vibe-app.tsx");
    expect(app).not.toContain("initialToken");
    expect(app).not.toContain("sessionToken");
  });

  it("purge la valeur héritée au montage", () => {
    expect(codeOnly("lib/vibe/context/AuthContext.tsx")).toContain(
      "purgeLegacyAuthStorage"
    );
    expect(codeOnly("lib/vibe/services/storageAdapter.ts")).toContain(
      'AppStorage.removeItem("vibe_jwt_token")'
    );
  });
});

describe("E-08 — révocation d'appareil publiée dans Redis", () => {
  it("`blacklistTokenValue` alimente aussi Redis", () => {
    const code = codeOnly("lib/vibe/server/api/backend/config.ts");
    expect(code).toContain("revokeTokenHashInRedis");
    expect(code).toContain("revokeJtiInRedis");
  });

  it("le chemin rapide consulte l'empreinte et le jti", () => {
    const code = codeOnly("lib/auth/session.ts");
    expect(code).toContain("jti:");
    expect(codeOnly("lib/auth/session-revocation.ts")).toContain(
      "auth:revoked-jti:"
    );
  });
});

describe("M-12 / M-13 — révocations et PIN", () => {
  it("la réinitialisation admin du mot de passe incrémente token_version", () => {
    const code = codeOnly("app/(chat)/site/actions/admin-users.ts");
    const passwordUpdate = code.slice(
      code.indexOf("if (targetHash)"),
      code.indexOf("INSERT INTO user_account_actions")
    );
    expect(passwordUpdate).toContain("bumpAccountTokenVersion");
  });

  it("deleteTrailingMessages exige le déverrouillage PIN", () => {
    const code = codeOnly("app/(chat)/actions.ts");
    const body = code.slice(
      code.indexOf("export async function deleteTrailingMessages"),
      code.indexOf("export async function updateChatVisibility")
    );
    expect(body).toContain("assertChatUnlocked");
  });
});

describe("F-01 — unicité des identités versionnée", () => {
  it("la migration et son entrée de journal existent ensemble", () => {
    expect(() =>
      source("lib/db/migrations/0113_users_identity_unique.sql")
    ).not.toThrow();
    expect(source("lib/db/migrations/meta/_journal.json")).toContain(
      "0113_users_identity_unique"
    );
    expect(source("scripts/check-db-schema.mjs")).toContain(
      "uq_users_email_lower"
    );
  });

  it("le 23505 est traité comme un refus métier", () => {
    const auth = [
      codeOnly("lib/auth/server/register.ts"),
      codeOnly("lib/auth/server/profile.ts"),
    ].join("\n");
    expect(auth).toContain('=== "23505"');
    expect(codeOnly("app/(auth)/actions.ts")).toContain('=== "23505"');
  });
});

describe("F-02 et M-04 — OTP hachés, mot de passe actuel limité", () => {
  it("les codes OTP passent par HMAC avant écriture", () => {
    const code = codeOnly("lib/auth/verification.ts");
    expect(code).toContain("hashVerificationCode");
  });

  it("la vérification du mot de passe actuel est limitée par compte et IP", () => {
    const code = codeOnly("app/(chat)/api/settings/route.ts");
    expect(code).toContain("profile_credentials");
    expect(code).toContain("enforceApiRateLimit");
  });
});
