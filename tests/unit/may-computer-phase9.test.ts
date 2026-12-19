import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checkComputerVmHealth } from "@/lib/may/computer/health";
import { InstaboxVmClient } from "@/lib/may/computer/instabox-client";
import {
  computeDynamicConcurrencyLimit,
  computeFairnessScore,
} from "@/lib/may/computer/queue";

const ROOT = path.resolve(import.meta.dirname, "../..");

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: vi.fn(async () => ({
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          catch: async () => {},
        }),
        returning: async () => [
          {
            id: "inc-1",
            kind: "vm_deleted",
            publicMessage:
              "L'ordinateur de May est actuellement indisponible suite à un incident d'infrastructure.",
            usersNotifiedAt: null,
          },
        ],
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
          orderBy: () => ({
            limit: async () => [],
          }),
        }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          catch: async () => {},
        }),
      }),
    }),
  })),
}));

describe("Phase 9 — Panne VM, charge simulée et documentation d'exploitation", () => {
  it("détecte une VM supprimée/injoignable sans jamais tenter de la recréer automatiquement", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    const mockFetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ method: init?.method ?? "GET", url: String(input) });
        return new Response("Not found", { status: 404 });
      }
    );

    const client = new InstaboxVmClient({
      apiKey: "ibk_test",
      fetch: mockFetch as unknown as typeof fetch,
    });

    const status = await checkComputerVmHealth({ client });
    expect(status.available).toBe(false);
    expect(status.machineStatus).toBe("missing");
    expect(status.incidentMessage).toBeTruthy();
    // Aucun appel POST /v1/machines (aucune recréation silencieuse)
    expect(
      calls.some((c) => c.method === "POST" && c.url.endsWith("/v1/machines"))
    ).toBe(false);
  });

  it("simule une montée en charge multi-utilisateurs tout en bornant la concurrence", () => {
    const limit = computeDynamicConcurrencyLimit({
      activeContainers: 2,
      cpuCores: 4,
      diskFreeBytes: 6 * 1024 * 1024 * 1024,
      diskTotalBytes: 20 * 1024 * 1024 * 1024,
      diskUsedBytes: 14 * 1024 * 1024 * 1024,
      load1m: 1.2,
      ramFreeBytes: 3 * 1024 * 1024 * 1024,
      ramTotalBytes: 8 * 1024 * 1024 * 1024,
    });
    expect(limit).toBeGreaterThanOrEqual(2);
    expect(limit).toBeLessThanOrEqual(6);

    // 20 utilisateurs arrivent en rafale : les comptes sobres passent avant le compte intensif
    const arrivals = Array.from({ length: 20 }, (_, i) => ({
      id: `user-${i}`,
      score: computeFairnessScore({
        arrivalMs: 1_700_000_000_000 + i * 1000,
        recentUsageSeconds: i === 0 ? 1200 : 10,
      }),
    })).sort((a, b) => a.score - b.score);

    expect(arrivals[0]?.id).toBe("user-1");
    expect(arrivals.at(-1)?.id).toBe("user-0");
  });

  it("fournit runbook, scripts SSH idempotents et documentation légale sans exposer le fournisseur", () => {
    const runbook = readFileSync(
      path.join(ROOT, "scripts/may-computer/RUNBOOK.md"),
      "utf8"
    );
    const privacy = readFileSync(
      path.join(ROOT, "app/(chat)/site/legal/privacy/page.tsx"),
      "utf8"
    );
    const terms = readFileSync(
      path.join(ROOT, "app/(chat)/site/legal/terms/page.tsx"),
      "utf8"
    );

    expect(runbook).toContain("update-runtime.sh");
    expect(runbook).toContain("rollback");
    expect(privacy).toContain("environnement de travail isolé dans le cloud");
    expect(privacy).toContain("1 Go");
    expect(privacy).not.toContain("Instabox");
    expect(terms).toContain("environnements cloud isolés");
    expect(terms).toContain("1 Go");
    expect(terms).not.toContain("Instabox");
  });
});
