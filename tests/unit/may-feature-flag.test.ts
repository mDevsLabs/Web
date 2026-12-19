import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbFlagsState = vi.hoisted(() => ({
  rows: [] as Array<{ enabled: boolean; scope: string; targetKey: string }>,
}));

const sessionState = vi.hoisted(() => ({
  tier: "plus" as "free" | "plus" | "pro" | "max",
  tierUnavailable: false,
  user: {
    email: "plus@example.com",
    id: "user-plus-1",
    limit: 1000,
    tier: "Plus",
    tokensUsed: 0,
    username: "plususer",
  } as {
    email: string;
    id: string;
    limit: number;
    tier: string;
    tokensUsed: number;
    username: string;
  } | null,
}));

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn(async () => ({
    select: () => ({
      from: async () => dbFlagsState.rows,
    }),
  })),
}));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: vi.fn(async () =>
    sessionState.user
      ? { user: sessionState.user, userId: sessionState.user.id }
      : null
  ),
  unauthorizedResponse: vi.fn(
    () => new Response("Unauthorized", { status: 401 })
  ),
}));

vi.mock("@/lib/chat/auth", () => ({
  resolveEffectiveUserTier: vi.fn(async () => {
    if (sessionState.tierUnavailable) {
      return {
        ok: false,
        response: new Response(
          JSON.stringify({ code: "service_unavailable" }),
          { status: 503 }
        ),
      };
    }
    return { ok: true, tier: sessionState.tier };
  }),
}));

import { GET as getMayStatus } from "@/app/(chat)/api/may/status/route";
import { evaluateMayFeatureFlag } from "@/lib/may/feature-flag";

const ENV_KEYS = [
  "MAY_ENABLED",
  "MAY_PUBLIC_TIERS",
  "MAY_ALLOWED_EMAILS",
  "MAY_ALLOWED_USER_IDS",
] as const;

describe("May — Feature flag et ouverture par défaut Plus / Pro / Max", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    dbFlagsState.rows = [];
    sessionState.tier = "plus";
    sessionState.tierUnavailable = false;
    sessionState.user = {
      email: "plus@example.com",
      id: "user-plus-1",
      limit: 1000,
      tier: "Plus",
      tokensUsed: 0,
      username: "plususer",
    };
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it("autorise par défaut les comptes Plus, Pro et Max sans MAY_PUBLIC_TIERS ni ligne DB", async () => {
    for (const tier of ["plus", "Plus", "pro", "Pro", "max", "Max"]) {
      const res = await evaluateMayFeatureFlag({
        email: "user@example.com",
        tier,
        userId: "user-1",
      });
      expect(res, `tier=${tier}`).toEqual({
        allowed: true,
        reason: "tier_allowed",
      });
    }
  });

  it("refuse le forfait Free même sans restriction d'environnement", async () => {
    const res = await evaluateMayFeatureFlag({
      email: "free@example.com",
      tier: "free",
      userId: "user-free",
    });
    expect(res).toEqual({ allowed: false, reason: "not_enrolled" });
  });

  it("respecte MAY_ENABLED=false comme interrupteur d'urgence global", async () => {
    process.env.MAY_ENABLED = "false";
    const res = await evaluateMayFeatureFlag({
      email: "plus@example.com",
      tier: "plus",
      userId: "user-plus-1",
    });
    expect(res).toEqual({ allowed: false, reason: "global_disabled" });
  });

  it("respecte une restriction explicite MAY_PUBLIC_TIERS (ex. pro,max refuse plus)", async () => {
    process.env.MAY_PUBLIC_TIERS = "pro,max";
    const plusRes = await evaluateMayFeatureFlag({
      email: "plus@example.com",
      tier: "plus",
      userId: "user-plus-1",
    });
    const proRes = await evaluateMayFeatureFlag({
      email: "pro@example.com",
      tier: "pro",
      userId: "user-pro-1",
    });
    expect(plusRes).toEqual({ allowed: false, reason: "not_enrolled" });
    expect(proRes).toEqual({ allowed: true, reason: "tier_allowed" });
  });

  it("respecte les surcharges DB global/tier/user", async () => {
    dbFlagsState.rows = [{ enabled: false, scope: "tier", targetKey: "plus" }];
    expect(
      await evaluateMayFeatureFlag({
        email: "plus@example.com",
        tier: "plus",
        userId: "user-plus-1",
      })
    ).toEqual({ allowed: false, reason: "not_enrolled" });

    dbFlagsState.rows = [
      { enabled: false, scope: "tier", targetKey: "plus" },
      { enabled: true, scope: "user", targetKey: "plus@example.com" },
    ];
    expect(
      await evaluateMayFeatureFlag({
        email: "plus@example.com",
        tier: "plus",
        userId: "user-plus-1",
      })
    ).toEqual({ allowed: true, reason: "user_allowed" });
  });

  it("GET /api/may/status autorise un compte Plus avec Cache-Control no-store", async () => {
    const res = await getMayStatus();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const json = (await res.json()) as {
      allowed: boolean;
      reason: string;
      tier: string;
    };
    expect(json.allowed).toBe(true);
    expect(json.reason).toBe("ok");
    expect(json.tier).toBe("plus");
  });

  it("GET /api/may/status renvoie unavailable (et non plan_required) en cas de panne tier 503", async () => {
    sessionState.tierUnavailable = true;
    const res = await getMayStatus();
    const json = (await res.json()) as { allowed: boolean; reason: string };
    expect(json.allowed).toBe(false);
    expect(json.reason).toBe("unavailable");
  });
});
