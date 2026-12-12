import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

// Base32 RFC 4648 : un secret TOTP ne doit jamais apparaître en clair en base.
const BASE32_RE = /^[A-Z2-7]{16,}$/;

describe("S-12 — Chiffrement TOTP, hachage des backup codes et purge des secrets en clair", () => {
  const ORIGINAL_KEY = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MCP_ENCRYPTION_KEY =
      "cle-maitresse-totp-test-minimum-32-octets!!";
  });

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) {
      delete process.env.MCP_ENCRYPTION_KEY;
    } else {
      process.env.MCP_ENCRYPTION_KEY = ORIGINAL_KEY;
    }
    vi.restoreAllMocks();
  });

  it("enrôle un TOTP en écrivant un ciphertext AES-256-GCM (AAD lié à userId) et des backup codes hachés", async () => {
    const writtenRows: Array<{
      backupCodes: string[];
      secret: string;
      userId: string;
      verified: boolean;
    }> = [];

    vi.resetModules();
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        insert: () => ({
          values: (row: {
            backupCodes: string[];
            secret: string;
            userId: string;
            verified: boolean;
          }) => ({
            onConflictDoUpdate: () => ({
              returning: async () => {
                writtenRows.push(row);
                return [
                  {
                    ...row,
                    createdAt: new Date(),
                    verifiedAt: null,
                  },
                ];
              },
            }),
          }),
        }),
      }),
    }));

    const totpModule = await import("@/lib/auth/totp");
    const enrollment = await totpModule.enrollUserTotp({
      accountLabel: "alice@exemple.fr",
      userId: "user-alice",
    });

    expect(enrollment.secret).toMatch(BASE32_RE);
    expect(enrollment.otpauthUrl).toContain("otpauth://totp/");
    expect(enrollment.backupCodes.length).toBeGreaterThanOrEqual(6);

    expect(writtenRows).toHaveLength(1);
    const persisted = writtenRows[0];
    // Jamais la graine base32 en clair en base.
    expect(persisted.secret.startsWith("v2.")).toBe(true);
    expect(persisted.secret).not.toContain(enrollment.secret);
    expect(persisted.secret).not.toMatch(BASE32_RE);

    // Codes de secours hachés individuellement (scrypt salé), jamais en clair.
    expect(persisted.backupCodes).toHaveLength(enrollment.backupCodes.length);
    for (let i = 0; i < enrollment.backupCodes.length; i++) {
      expect(persisted.backupCodes[i]).toMatch(/^scrypt\$/);
      expect(persisted.backupCodes[i]).not.toBe(enrollment.backupCodes[i]);
    }
  });

  it("vérifie un code TOTP valide, refuse un AAD d'un autre compte, et consomme les backup codes", async () => {
    process.env.MCP_ENCRYPTION_KEY =
      "cle-maitresse-totp-test-minimum-32-octets!!";

    type StoredTotpRow = {
      backupCodes: string[];
      createdAt: Date;
      secret: string;
      userId: string;
      verified: boolean;
      verifiedAt: Date | null;
    };
    let storedRow: StoredTotpRow | null = null;
    const readStoredRow = (): StoredTotpRow | null => storedRow;

    vi.resetModules();
    vi.doMock("@/lib/db/queries/connection", () => ({
      dbReady: async () => ({
        insert: () => ({
          values: (row: {
            backupCodes: string[];
            secret: string;
            userId: string;
            verified: boolean;
          }) => ({
            onConflictDoUpdate: () => ({
              returning: async () => {
                storedRow = {
                  ...row,
                  createdAt: new Date(),
                  verifiedAt: null,
                };
                return [storedRow];
              },
            }),
          }),
        }),
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => (storedRow ? [storedRow] : []),
            }),
          }),
        }),
        update: () => ({
          set: (patch: Partial<NonNullable<typeof storedRow>>) => ({
            where: () => ({
              returning: async () => {
                if (!storedRow) return [];
                storedRow = { ...storedRow, ...patch };
                return [storedRow];
              },
            }),
          }),
        }),
      }),
    }));

    const totpModule = await import("@/lib/auth/totp");
    const enrollment = await totpModule.enrollUserTotp({
      accountLabel: "bob@exemple.fr",
      userId: "user-bob",
    });

    const validCode = totpModule.generateTotpCode(enrollment.secret);
    expect(
      await totpModule.verifyUserTotp({
        code: validCode,
        userId: "user-bob",
      })
    ).toBe(true);
    expect(readStoredRow()?.verified).toBe(true);

    // Un ciphertext copié sur un autre userId doit échouer au déchiffrement (AAD).
    expect(
      totpModule.decryptTotpSecret(readStoredRow()!.secret, "user-attaquant")
    ).toBeNull();

    // Un backup code fonctionne une fois, puis est consommé.
    const backup = enrollment.backupCodes[0];
    expect(
      await totpModule.verifyUserBackupCode({
        code: backup,
        userId: "user-bob",
      })
    ).toBe(true);
    expect(
      await totpModule.verifyUserBackupCode({
        code: backup,
        userId: "user-bob",
      })
    ).toBe(false);
  });

  it("lib/vibe/server/api/backend/config.ts ne persiste jamais un JWT brut dans token_blacklist", () => {
    const source = readFileSync(
      path.join(ROOT, "lib/vibe/server/api/backend/config.ts"),
      "utf8"
    );
    const fnStart = source.indexOf("export async function blacklistToken(");
    expect(fnStart).toBeGreaterThan(-1);
    const fnEnd = source.indexOf("\nexport ", fnStart + 10);
    const body = source.slice(fnStart, fnEnd === -1 ? undefined : fnEnd);
    expect(body).not.toContain("VALUES ($" + "{token}");
    expect(body).not.toContain("args: [token]");
    expect(body).toContain("blacklistSessionToken");
  });

  it("dispose d'une migration SQL idempotente et d'un script de purge des secrets legacy", () => {
    const journal = JSON.parse(
      readFileSync(
        path.join(ROOT, "lib/db/migrations/meta/_journal.json"),
        "utf8"
      )
    ) as { entries: Array<{ tag: string }> };

    const purgeEntry = journal.entries.find((e) =>
      e.tag.includes("purge_plaintext_secrets")
    );
    expect(purgeEntry).toBeDefined();

    const sql = readFileSync(
      path.join(ROOT, `lib/db/migrations/${purgeEntry!.tag}.sql`),
      "utf8"
    );
    expect(sql).toContain("verification_codes");
    expect(sql).toContain("token_blacklist");
    expect(sql).toContain("mprojects_speech_generations");
    expect(sql).toContain("mprojects_image_generations");

    const script = readFileSync(
      path.join(ROOT, "scripts/purge-legacy-plaintext-secrets.ts"),
      "utf8"
    );
    expect(script).toContain("verification_codes");
    expect(script).toContain("token_blacklist");
    expect(script).toContain("user_totp");
  });
});
