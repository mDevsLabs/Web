import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toPublicCliDevice } from "@/lib/code/device-registry";
import { encryptTunnelSecret } from "@/lib/code/tunnel-vault";
import type { CliDevice } from "@/lib/db/schema";

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);

function makeDeviceRow(overrides: Partial<CliDevice> = {}): CliDevice {
  const now = new Date();
  return {
    arch: "x64",
    autoApproveMode: "off",
    availabilityMode: "background_service",
    capabilities: {},
    cliVersion: "1.0.0",
    createdAt: now,
    fingerprint: "abcdef1234567890abcdef1234567890",
    id: "11111111-1111-4111-8111-111111111111",
    lastSeenAt: now,
    name: "ChromeOS",
    platform: "linux",
    protocolVersion: 1,
    publicKey: "-----BEGIN PUBLIC KEY-----\nTEST\n-----END PUBLIC KEY-----",
    relaySecretEncrypted: null,
    revokedAt: null,
    serviceInstalled: true,
    status: "online",
    tunnelUrlEncrypted: null,
    updatedAt: now,
    userId: "user-1",
    ...overrides,
  };
}

describe("toPublicCliDevice — vérification réelle de hasTunnel", () => {
  const originalKey = process.env.MCP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.MCP_ENCRYPTION_KEY = KEY_A;
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.MCP_ENCRYPTION_KEY;
    } else {
      process.env.MCP_ENCRYPTION_KEY = originalKey;
    }
  });

  it("retourne hasTunnel=true uniquement lorsque tunnelUrl et relaySecret sont déchiffrables", () => {
    const row = makeDeviceRow({
      relaySecretEncrypted: encryptTunnelSecret("secret-relais-123"),
      tunnelUrlEncrypted: encryptTunnelSecret("https://route.opentunnel.test"),
    });

    const pub = toPublicCliDevice(row, []);
    expect(pub.hasTunnel).toBe(true);
  });

  it("retourne hasTunnel=false si les secrets ont été chiffrés avec une autre MCP_ENCRYPTION_KEY", () => {
    const row = makeDeviceRow({
      relaySecretEncrypted: encryptTunnelSecret("secret-relais-123"),
      tunnelUrlEncrypted: encryptTunnelSecret("https://route.opentunnel.test"),
    });

    process.env.MCP_ENCRYPTION_KEY = KEY_B;
    const pub = toPublicCliDevice(row, []);
    expect(pub.hasTunnel).toBe(false);
  });

  it("retourne hasTunnel=false lorsque tunnelUrlEncrypted est absent ou le coffre non configuré", () => {
    const missingTunnel = makeDeviceRow({
      relaySecretEncrypted: encryptTunnelSecret("secret-relais-123"),
      tunnelUrlEncrypted: null,
    });
    expect(toPublicCliDevice(missingTunnel, []).hasTunnel).toBe(false);

    const encryptedRow = makeDeviceRow({
      relaySecretEncrypted: encryptTunnelSecret("secret-relais-123"),
      tunnelUrlEncrypted: encryptTunnelSecret("https://route.opentunnel.test"),
    });
    delete process.env.MCP_ENCRYPTION_KEY;
    expect(toPublicCliDevice(encryptedRow, []).hasTunnel).toBe(false);
  });
});
