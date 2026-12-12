import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  extractMcpSecretKeys,
  groupMcpSecretKeysByServerId,
  redactArgument,
  sanitizeUrlForClient,
  toMcpServerDto,
  toMcpServerDtoList,
} from "@/lib/mcp/dto";
import {
  decrypt,
  encrypt,
  isEncrypted,
  isEncryptionConfigured,
  mcpSecretContext,
  needsReencrypt,
  reencrypt,
} from "@/lib/mcp/encryption";

const ENV_KEYS = [
  "MCP_ENCRYPTION_KEY",
  "MCP_ENCRYPTION_KEY_ID",
  "MCP_ENCRYPTION_PREVIOUS_KEYS",
  "MCP_ENCRYPTION_ALLOW_LEGACY_DERIVED_KEY",
  "DATABASE_URL",
  "POSTGRES_URL",
] as const;

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = saved[key];
    }
  }
});

/** Reproduit le chiffrement « legacy » (base64 nu, clé = SHA-256 de DATABASE_URL). */
function legacyEncrypt(plain: string, material: string): string {
  const key = createHash("sha256").update(material, "utf8").digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

/** Reproduit le format versionné `mai1.` (SHA-256 de la clé, sans AAD). */
function legacyVersionedEncrypt(
  plain: string,
  material: string,
  keyId = "v1"
): string {
  const key = createHash("sha256").update(material, "utf8").digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const payload = Buffer.concat([iv, cipher.getAuthTag(), enc]).toString(
    "base64"
  );
  return `mai1.${keyId}.${payload}`;
}

// 36 octets : au-dessus du minimum de 32 exigé de la clé maîtresse.
const MASTER_KEY = "cle-de-test-de-chiffrement-mcp-32-octets!";
const SERVER_A = "6f1f2a3c-0000-4000-8000-00000000000a";
const SERVER_B = "6f1f2a3c-0000-4000-8000-00000000000b";
const USER_1 = "user-1";
const USER_2 = "user-2";
const CONTEXT_A1 = mcpSecretContext({ serverId: SERVER_A, userId: USER_1 });

describe("Chiffrement MCP — clé dédiée obligatoire", () => {
  it("chiffre et déchiffre en format versionné v2 (HKDF + AAD)", () => {
    process.env.MCP_ENCRYPTION_KEY = MASTER_KEY;
    const stored = encrypt("s3cr3t-token", CONTEXT_A1);
    expect(stored.startsWith("v2.")).toBe(true);
    expect(stored.split(".")[1].length).toBeGreaterThan(0);
    expect(stored).not.toContain("s3cr3t-token");
    expect(decrypt(stored, CONTEXT_A1)).toBe("s3cr3t-token");
    expect(isEncrypted(stored)).toBe(true);
    expect(needsReencrypt(stored)).toBe(false);
  });

  it("refuse de chiffrer SANS clé dédiée au lieu de dériver de DATABASE_URL", () => {
    // L'ancienne implémentation dérivait la clé de DATABASE_URL puis, à défaut,
    // d'une constante de développement codée en dur : les secrets étaient
    // déchiffrables par quiconque connaissait l'URL de la base.
    process.env.DATABASE_URL = "postgres://user:pass@localhost:5432/mai";
    process.env.POSTGRES_URL = "postgres://user:pass@localhost:5432/mai";
    expect(isEncryptionConfigured()).toBe(false);
    expect(() => encrypt("secret", CONTEXT_A1)).toThrow(/MCP_ENCRYPTION_KEY/);
  });

  it("rejette une clé maîtresse trop courte", () => {
    process.env.MCP_ENCRYPTION_KEY = "clé-courte";
    expect(isEncryptionConfigured()).toBe(false);
    expect(() => encrypt("secret", CONTEXT_A1)).toThrow(/octets/);
  });

  it("lie le ciphertext à SON serveur et à SON compte (AAD)", () => {
    process.env.MCP_ENCRYPTION_KEY = MASTER_KEY;
    const stored = encrypt("secret-du-serveur-A", CONTEXT_A1);

    // Autre serveur, même compte.
    expect(
      decrypt(stored, mcpSecretContext({ serverId: SERVER_B, userId: USER_1 }))
    ).toBe("");
    // Même serveur, autre compte.
    expect(
      decrypt(stored, mcpSecretContext({ serverId: SERVER_A, userId: USER_2 }))
    ).toBe("");
    // Sans contexte explicite (contexte par défaut), aucun déchiffrement.
    expect(decrypt(stored)).toBe("");
  });

  it("ne déchiffre plus une valeur legacy sans opt-in explicite", () => {
    const legacy = legacyEncrypt("ancien-secret", "postgres://prod:5432/mai");
    process.env.DATABASE_URL = "postgres://prod:5432/mai";
    process.env.MCP_ENCRYPTION_KEY = MASTER_KEY;
    expect(decrypt(legacy, CONTEXT_A1)).toBe("");

    process.env.MCP_ENCRYPTION_ALLOW_LEGACY_DERIVED_KEY = "true";
    expect(decrypt(legacy, CONTEXT_A1)).toBe("ancien-secret");
  });

  it("déchiffre un secret v1 (mai1) et le ré-encode en v2", () => {
    process.env.MCP_ENCRYPTION_KEY = MASTER_KEY;
    const ancien = legacyVersionedEncrypt("jeton-v1", MASTER_KEY, "v1");

    expect(decrypt(ancien, CONTEXT_A1)).toBe("jeton-v1");
    expect(needsReencrypt(ancien)).toBe(true);

    const migrated = reencrypt(ancien, CONTEXT_A1);
    expect(migrated.status).toBe("reencrypted");
    expect(migrated.value.startsWith("v2.")).toBe(true);
    expect(decrypt(migrated.value, CONTEXT_A1)).toBe("jeton-v1");
    expect(reencrypt(migrated.value, CONTEXT_A1).status).toBe(
      "already_current"
    );
  });

  it("ne déchiffre jamais une valeur avec la mauvaise clé", () => {
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-de-chiffrement-mcp-clef-A";
    const stored = encrypt("valeur", CONTEXT_A1);
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-de-chiffrement-mcp-clef-B";
    expect(decrypt(stored, CONTEXT_A1)).toBe("");
  });

  it("gère la rotation via le trousseau de clés précédentes", () => {
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-de-chiffrement-mcp-v1----";
    process.env.MCP_ENCRYPTION_KEY_ID = "v1";
    const ancien = encrypt("jeton-à-migrer", CONTEXT_A1);
    expect(ancien.split(".")[1]).toBe("v1");

    // Rotation : nouvelle clé courante, ancienne clé conservée pour déchiffrer.
    process.env.MCP_ENCRYPTION_KEY = "cle-de-test-de-chiffrement-mcp-v2----";
    process.env.MCP_ENCRYPTION_KEY_ID = "v2";
    process.env.MCP_ENCRYPTION_PREVIOUS_KEYS = JSON.stringify({
      v1: "cle-de-test-de-chiffrement-mcp-v1----",
    });

    expect(decrypt(ancien, CONTEXT_A1)).toBe("jeton-à-migrer");

    const migrated = reencrypt(ancien, CONTEXT_A1);
    expect(migrated.status).toBe("reencrypted");
    expect(migrated.value.split(".")[1]).toBe("v2");
    expect(decrypt(migrated.value, CONTEXT_A1)).toBe("jeton-à-migrer");
    expect(reencrypt(migrated.value, CONTEXT_A1).status).toBe(
      "already_current"
    );
  });

  it("signale une valeur indéchiffrable sans la remplacer", () => {
    process.env.MCP_ENCRYPTION_KEY = MASTER_KEY;
    const legacy = legacyEncrypt("orphelin", "postgres://autre");
    expect(reencrypt(legacy, CONTEXT_A1)).toEqual({
      status: "undecryptable",
      value: legacy,
    });
  });
});

describe("DTO MCP — aucun secret ne sort de l'API", () => {
  const SECRET = "ghp_SUPER_SECRET_TOKEN_VALUE_1234567890";

  const row = {
    args: [`--token=${SECRET}`, "--verbose"],
    authConfig: { token: SECRET, username: "bot" },
    authType: "bearer",
    avgLatencyMs: 12,
    callCount: 3,
    command: "npx",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    description: "serveur de test",
    env: { GITHUB_TOKEN: SECRET, PLAIN: "ok" },
    headers: { Accept: "application/json", "X-Api-Key": SECRET },
    icon: "server",
    id: "6f1f2a3c-0000-4000-8000-000000000000",
    isEnabled: true,
    lastCallAt: null,
    lastSyncAt: null,
    name: "github",
    rateLimitPerMin: 60,
    requireApproval: "write_only",
    templateId: "github",
    timeoutMs: 15_000,
    toolOverrides: {},
    toolsCache: [],
    transport: "http",
    updatedAt: null,
    uptimeStatus: "online",
    url: `https://user:${SECRET}@mcp.example.com/rpc?token=${SECRET}&mode=json#access_token=${SECRET}`,
  };

  it("ne laisse passer aucune valeur secrète dans la sérialisation", () => {
    const dto = toMcpServerDto(row);
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toContain("SUPER_SECRET");
    expect(serialized).not.toContain("ghp_");
    // Les valeurs utiles à l'UI restent présentes.
    expect(dto.name).toBe("github");
    expect(dto.transport).toBe("http");
    expect(dto.timeoutMs).toBe(15_000);
    expect(dto.toolOverrides).toEqual({});
    // Les colonnes sensibles sont présentes mais toujours vides.
    expect(dto.env).toEqual({});
    expect(dto.headers).toEqual({});
    expect(dto.authConfig).toEqual({});
  });

  it("expose seulement les NOMS de clés configurées", () => {
    const dto = toMcpServerDto(row);
    expect(dto.secretKeys).toEqual({
      auth: ["token", "username"],
      env: ["GITHUB_TOKEN", "PLAIN"],
      header: ["Accept", "X-Api-Key"],
    });
    expect(JSON.stringify(dto.secretKeys)).not.toContain(SECRET);
  });

  it("nettoie l'URL (identifiants et paramètres sensibles) et les arguments", () => {
    const dto = toMcpServerDto(row);
    expect(dto.url).not.toContain(SECRET);
    expect(dto.url).not.toContain("user:");
    expect(dto.url).toContain("token=***");
    expect(dto.args).toEqual(["--token=***", "--verbose"]);
    expect(redactArgument("--api-key=abcd1234")).toBe("--api-key=***");
    expect(redactArgument("Authorization:abcd1234")).toBe("Authorization:***");
    expect(redactArgument("--verbose")).toBe("--verbose");
  });

  it("écarte les entrées non conformes au lieu de les renvoyer brutes", () => {
    expect(toMcpServerDto({ env: "pas-un-objet", name: 42 }).env).toEqual({});
    expect(toMcpServerDto({ args: [1, null, "ok"] }).args).toEqual(["ok"]);
    expect(sanitizeUrlForClient("pas une url")).toBeNull();
    expect(sanitizeUrlForClient(null)).toBeNull();
  });

  it("fusionne les clés de secrets chiffrés (sans valeurs) dans secretKeys", () => {
    const map = groupMcpSecretKeysByServerId([
      { key: "token", kind: "auth", serverId: "srv-1" },
      { key: "API_KEY", kind: "env", serverId: "srv-1" },
      { key: "X-Custom", kind: "header", serverId: "srv-1" },
    ]);
    const list = toMcpServerDtoList(
      [{ ...row, authConfig: {}, env: {}, headers: {}, id: "srv-1" }],
      map
    );
    expect(list[0]?.secretKeys).toEqual({
      auth: ["token"],
      env: ["API_KEY"],
      header: ["X-Custom"],
    });
    expect(extractMcpSecretKeys([{ key: "token", kind: "auth" }])).toEqual({
      auth: ["token"],
      env: [],
      header: [],
    });
  });
});
