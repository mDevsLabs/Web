import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type StoredDevice = {
  deviceLabel: string | null;
  id: string;
  platform: string;
  revokedAt: Date | null;
  token: string;
  userId: string;
};

const rowsByToken = new Map<string, StoredDevice>();
const mockRequireMayAccess = vi.fn();
const mockRecordMayAuditEvent = vi.fn(async (_p: unknown) => undefined);

const fakeDb = {
  insert: () => ({
    values: (val: {
      deviceLabel: string | null;
      platform: string;
      revokedAt: Date | null;
      token: string;
      userId: string;
    }) => ({
      onConflictDoNothing: () => ({
        returning: async () => {
          if (rowsByToken.has(val.token)) {
            return [];
          }
          const created: StoredDevice = {
            deviceLabel: val.deviceLabel,
            id: `dev-${rowsByToken.size + 1}`,
            platform: val.platform,
            revokedAt: val.revokedAt,
            token: val.token,
            userId: val.userId,
          };
          rowsByToken.set(val.token, created);
          return [{ id: created.id }];
        },
      }),
    }),
  }),
  select: () => ({
    from: () => ({
      where: () => ({
        limit: async () => {
          // Retourne la ligne correspondant au dernier jeton recherché dans le test
          const all = [...rowsByToken.values()];
          return all.length > 0 ? [all[0]] : [];
        },
      }),
    }),
  }),
  update: () => ({
    set: (patch: Partial<StoredDevice>) => ({
      where: () => ({
        returning: async () => {
          const existing = [...rowsByToken.values()][0];
          if (!existing) return [];
          Object.assign(existing, patch);
          return [{ id: existing.id }];
        },
      }),
    }),
  }),
};

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => fakeDb,
}));
vi.mock("@/lib/may/access", () => ({
  requireMayAccess: (p: unknown) => mockRequireMayAccess(p),
}));
vi.mock("@/lib/may/audit", () => ({
  recordMayAuditEvent: (p: unknown) => mockRecordMayAuditEvent(p),
}));

import { POST } from "@/app/(chat)/api/may/devices/route";

const PUSH_TOKEN = "fcm_token_unique_1234567890abcdef";

describe("R-06 — Refus de réaffectation silencieuse d'un jeton d'appareil May", () => {
  beforeEach(() => {
    rowsByToken.clear();
    mockRequireMayAccess.mockReset();
    mockRecordMayAuditEvent.mockClear();
  });

  it("refuse avec 409 conflict lorsqu'un autre compte tente d'enregistrer un jeton existant et laisse la ligne intacte", async () => {
    rowsByToken.set(PUSH_TOKEN, {
      deviceLabel: "iPhone Alice",
      id: "dev-alice",
      platform: "ios",
      revokedAt: null,
      token: PUSH_TOKEN,
      userId: "user-alice",
    });

    mockRequireMayAccess.mockResolvedValue({
      allowed: true,
      context: { userId: "user-bob" },
    });

    const res = await POST(
      new Request("https://example.com/api/may/devices", {
        body: JSON.stringify({
          deviceLabel: "Android Bob",
          platform: "android",
          token: PUSH_TOKEN,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(409);
    const stored = rowsByToken.get(PUSH_TOKEN);
    expect(stored?.userId).toBe("user-alice");
    expect(stored?.deviceLabel).toBe("iPhone Alice");
    expect(mockRecordMayAuditEvent).not.toHaveBeenCalled();
  });

  it("autorise le ré-enregistrement par le même utilisateur (mise à jour du libellé)", async () => {
    rowsByToken.set(PUSH_TOKEN, {
      deviceLabel: "iPhone Alice",
      id: "dev-alice",
      platform: "ios",
      revokedAt: new Date("2026-12-01T00:00:00Z"),
      token: PUSH_TOKEN,
      userId: "user-alice",
    });

    mockRequireMayAccess.mockResolvedValue({
      allowed: true,
      context: { userId: "user-alice" },
    });

    const res = await POST(
      new Request("https://example.com/api/may/devices", {
        body: JSON.stringify({
          deviceLabel: "iPhone Alice Pro",
          platform: "ios",
          token: PUSH_TOKEN,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    );

    expect(res.status).toBe(201);
    const stored = rowsByToken.get(PUSH_TOKEN);
    expect(stored?.userId).toBe("user-alice");
    expect(stored?.deviceLabel).toBe("iPhone Alice Pro");
    expect(stored?.revokedAt).toBeNull();
  });
});
