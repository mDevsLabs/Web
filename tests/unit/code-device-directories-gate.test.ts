import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockRequireUser = vi.fn();
const mockGetCliBridgeFlags = vi.fn();
const mockResolveEffectiveUserTier = vi.fn();
const mockListUserCliDevices = vi.fn();
const mockRelaySignedDeviceRequest = vi.fn();

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: () => mockRequireUser(),
  unauthorizedResponse: () => new Response("Unauthorized", { status: 401 }),
}));
vi.mock("@/lib/features/cli-bridge-flags", () => ({
  getCliBridgeFlags: () => mockGetCliBridgeFlags(),
}));
vi.mock("@/lib/chat/auth", () => ({
  resolveEffectiveUserTier: (u: unknown) => mockResolveEffectiveUserTier(u),
}));
vi.mock("@/lib/code/device-registry", () => ({
  listUserCliDevices: (id: string) => mockListUserCliDevices(id),
}));
vi.mock("@/lib/code/remote-relay", () => ({
  relaySignedDeviceRequest: (p: unknown) => mockRelaySignedDeviceRequest(p),
}));

import { GET } from "@/app/api/code/devices/[id]/directories/route";

describe("R-05 — Garde requireRemoteControlAccess sur GET /api/code/devices/[id]/directories", () => {
  beforeEach(() => {
    mockRequireUser.mockReset().mockResolvedValue({
      user: { email: "alice@exemple.fr", id: "user-alice", tier: "Free" },
      userId: "user-alice",
    });
    mockGetCliBridgeFlags.mockReset().mockReturnValue({
      "cli.devices": true,
      "cli.plugins": true,
      "cli.remoteControl": true,
      "cli.remoteLiveView": true,
    });
    mockResolveEffectiveUserTier
      .mockReset()
      .mockResolvedValue({ ok: true, tier: "free" });
    mockListUserCliDevices.mockReset().mockResolvedValue([
      {
        hasTunnel: true,
        id: "dev-1",
        roots: [],
        status: "online",
      },
    ]);
    mockRelaySignedDeviceRequest.mockReset().mockResolvedValue({
      data: {
        base: "/home/alice",
        directories: [{ name: "proj", path: "/home/alice/proj" }],
        home: "/home/alice",
        parent: "/home",
        truncated: false,
      },
      ok: true,
    });
  });

  it("refuse un compte Free avec 403 plan_required sans relayer vers l'appareil", async () => {
    const res = await GET(
      new Request("https://example.com/api/code/devices/dev-1/directories"),
      { params: Promise.resolve({ id: "dev-1" }) }
    );

    expect(res.status).toBe(403);
    const body = (await res.json()) as { code?: string; error?: string };
    expect(body.code ?? body.error).toBe("plan_required");
    expect(mockRelaySignedDeviceRequest).not.toHaveBeenCalled();
  });

  it("refuse avec 403 access_denied si le flag cli.remoteControl est désactivé", async () => {
    mockGetCliBridgeFlags.mockReturnValue({
      "cli.devices": true,
      "cli.plugins": true,
      "cli.remoteControl": false,
      "cli.remoteLiveView": false,
    });
    mockResolveEffectiveUserTier.mockResolvedValue({ ok: true, tier: "pro" });

    const res = await GET(
      new Request("https://example.com/api/code/devices/dev-1/directories"),
      { params: Promise.resolve({ id: "dev-1" }) }
    );

    expect(res.status).toBe(403);
    expect(mockRelaySignedDeviceRequest).not.toHaveBeenCalled();
  });

  it("autorise et relaie normalement pour un forfait payant avec flag actif", async () => {
    mockResolveEffectiveUserTier.mockResolvedValue({ ok: true, tier: "plus" });

    const res = await GET(
      new Request("https://example.com/api/code/devices/dev-1/directories"),
      { params: Promise.resolve({ id: "dev-1" }) }
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      directories?: Array<{ name: string; path: string }>;
      mode?: string;
    };
    expect(body.mode).toBe("live");
    expect(body.directories).toHaveLength(1);
    expect(mockRelaySignedDeviceRequest).toHaveBeenCalledTimes(1);
  });
});
