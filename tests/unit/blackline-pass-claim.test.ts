import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// BUG-M13 : le serveur enregistrait la progression sans vérifier ni débiter
// les 150 BW. Le claim doit désormais être refusé sans solde, et la transaction
// doit rester atomique.

const { claimMock } = vi.hoisted(() => ({ claimMock: vi.fn() }));

vi.mock("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    user: {
      email: "joueur@test.local",
      id: "user-1",
      tier: "Free",
      username: "joueur",
    },
    userId: "user-1",
  }),
}));

vi.mock("@/lib/blackline/shop-queries", () => ({
  claimBlackworldPassTier: claimMock,
  getBlackworldPassState: vi.fn(),
}));

import { POST } from "@/app/(chat)/api/blackline/pass/route";

const TIER = {
  boostDurationMin: 30,
  boostKind: "bw_mult" as const,
  boostLabel: "Boost primes BW +20 % (30 min)",
  boostValue: 20,
  color: "#f2c954",
  costBw: 150,
  monthKey: "2026-12",
  rewardDescription: "Prime BW",
  rewardKind: "bw" as const,
  rewardName: "Prime +90 BW",
  rewardTarget: "90",
  tier: 1,
};

function post(body: unknown) {
  return POST(
    new NextRequest("https://test.local/api/blackline/pass", {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      method: "POST",
    })
  );
}

beforeEach(() => {
  claimMock.mockReset();
});

describe("POST /api/blackline/pass", () => {
  it("refuse un claim sans solde (402) sans progression", async () => {
    claimMock.mockResolvedValue({
      balanceBw: 40,
      code: "insufficient_funds",
      message:
        "BW insuffisants : 150 BW requis pour cette étape (solde 40 BW).",
      ok: false,
    });

    const res = await post({ tier: 1 });

    expect(res.status).toBe(402);
    const body = (await res.json()) as {
      details?: { balanceBw?: number };
      message?: string;
    };
    expect(body.details?.balanceBw).toBe(40);
    expect(body.message).toContain("BW insuffisants");
    expect(claimMock).toHaveBeenCalledWith("user-1", 1, expect.any(Date));
  });

  it("M-51 : refuse un solde absolu `walletBw` (400), rien n'est crédité", async () => {
    const res = await post({ tier: 1, walletBw: 1_000_000 });

    expect(res.status).toBe(400);
    expect(claimMock).not.toHaveBeenCalled();
  });

  it("F-05 / M-51 : refuse tout `walletDelta` client arbitraire (400)", async () => {
    for (const walletDelta of [1, 40, 2000, 1_000_000]) {
      const res = await post({ tier: 1, walletDelta });

      expect(res.status).toBe(400);
      expect(claimMock).not.toHaveBeenCalled();
    }
  });

  it("refuse un déblocage hors séquence (400)", async () => {
    claimMock.mockResolvedValue({
      code: "sequence",
      message: "Déblocage séquentiel requis : débloquez d'abord le palier 1.",
      ok: false,
    });

    const res = await post({ tier: 3 });

    expect(res.status).toBe(400);
    expect(claimMock).toHaveBeenCalledWith("user-1", 3, expect.any(Date));
  });

  it("renvoie l'état complet quand le débit a réussi", async () => {
    claimMock.mockResolvedValue({
      activeBoosts: [],
      alreadyClaimed: false,
      balanceBw: 0,
      claimedTiers: [1],
      creditedBw: 150,
      costBw: 150,
      monthKey: "2026-12",
      monthLabel: "Décembre 2026",
      nextTier: 2,
      ok: true,
      rewardBw: 90,
      tier: TIER,
      tiers: [TIER],
      totalTiers: 50,
    });

    const res = await post({ tier: 1 });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      balanceBw: 0,
      claimedTiers: [1],
      ok: true,
    });
  });

  it("borne le delta annoncé par le client au schéma", async () => {
    const res = await post({ tier: 1, walletDelta: -10 });
    expect(res.status).toBe(400);
    expect(claimMock).not.toHaveBeenCalled();
  });
});

describe("claimBlackworldPassTier — invariant de transaction", () => {
  it("sérialise le claim et conditionne le débit dans l'UPDATE", () => {
    const source = readFileSync(
      fileURLToPath(
        new URL("../../lib/blackline/shop-queries.ts", import.meta.url)
      ),
      "utf8"
    );

    // Verrou par compte et par mois : deux claims concurrents ne se croisent pas.
    expect(source).toContain("pg_advisory_xact_lock");
    // Le débit porte sa propre condition et son retour : zéro ligne = refus.
    expect(source).toContain("gte(blackworldWallet.balanceBw, costBw)");
    expect(source).toContain("if (!debite)");
    // M-51 : plus de solde absolu accepté ; le delta est plafonné et crédité
    // au plus une fois par jour UTC.
    expect(source).not.toContain("normaliserSoldeAnnonce");
    expect(source).not.toContain("normaliserDelta");
    expect(source).not.toContain("memeJourUtc");
    expect(source).not.toContain("walletDelta");
    // La progression n'est plus lue hors transaction avant le débit.
    expect(source).not.toContain("const state = await getBlackworldPassState");
  });
});
