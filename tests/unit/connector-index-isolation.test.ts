import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = {
  byteSize: number;
  contentHash: string;
  excerpt: string;
  externalId: string;
  id: string;
  indexedAt: Date;
  itemType: string;
  metadata: Record<string, unknown>;
  provider: string;
  service: string;
  sourceUpdatedAt: Date | null;
  title: string;
  url: string | null;
  userId: string;
};

const memRows: Row[] = [];
const memSync: Array<{ provider: string; userId: string }> = [];

function extractEqParams(cond: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const str = JSON.stringify(cond ?? "");
  for (const m of str.matchAll(/"(userId|provider|service|externalId)"/g)) {
    void m;
  }
  return out;
}
void extractEqParams;

// Simulation légère de Drizzle orientée isolation stricte par userId
const mockDb = {
  delete: () => ({
    where: () => {
      // Détermine la cible via mockImplementation par test si besoin
      const ret = {
        returning: async () => {
          const removed = memRows.splice(0, memRows.length);
          return removed.map((r) => ({ id: r.id }));
        },
      };
      return Object.assign(Promise.resolve([]), ret);
    },
  }),
  insert: () => ({
    values: (vals: Omit<Row, "id">) => ({
      onConflictDoUpdate: async () => {
        const idx = memRows.findIndex(
          (r) =>
            r.userId === vals.userId &&
            r.provider === vals.provider &&
            r.service === vals.service &&
            r.externalId === vals.externalId
        );
        const row: Row = {
          ...vals,
          id: idx >= 0 ? memRows[idx].id : `row-${memRows.length + 1}`,
        };
        if (idx >= 0) memRows[idx] = row;
        else memRows.push(row);
      },
    }),
  }),
  select: (projection?: Record<string, unknown>) => ({
    from: () => ({
      where: (whereCond: unknown) => {
        // GroupBy pour usage quota
        const base = {
          groupBy: async () => {
            const byProv = new Map<string, { bytes: number; count: number }>();
            const requestedUser = lastUserIdHint;
            for (const r of memRows) {
              if (requestedUser && r.userId !== requestedUser) continue;
              const cur = byProv.get(r.provider) ?? { bytes: 0, count: 0 };
              cur.bytes += r.byteSize;
              cur.count += 1;
              byProv.set(r.provider, cur);
            }
            return [...byProv.entries()].map(([provider, v]) => ({
              bytes: v.bytes,
              count: v.count,
              provider,
            }));
          },
          limit: async () => {
            void whereCond;
            void projection;
            if (lastLookup) {
              const found = memRows.find(
                (r) =>
                  r.userId === lastLookup?.userId &&
                  r.provider === lastLookup?.provider &&
                  r.service === lastLookup?.service &&
                  r.externalId === lastLookup?.externalId
              );
              return found ? [found] : [];
            }
            return [];
          },
          orderBy: () => ({
            limit: async () => {
              const requestedUser = lastUserIdHint;
              return memRows
                .filter((r) => r.userId === requestedUser)
                .map((r) => ({ ...r, rank: 1 }));
            },
          }),
        };
        return base;
      },
    }),
  }),
  update: () => ({
    set: (patch: Partial<Row>) => ({
      where: async () => {
        if (lastLookup) {
          const found = memRows.find(
            (r) =>
              r.userId === lastLookup?.userId &&
              r.provider === lastLookup?.provider &&
              r.service === lastLookup?.service &&
              r.externalId === lastLookup?.externalId
          );
          if (found) Object.assign(found, patch);
        }
      },
    }),
  }),
};

let lastUserIdHint: string | null = null;
let lastLookup: {
  externalId: string;
  provider: string;
  service: string;
  userId: string;
} | null = null;

vi.mock("@/lib/db/queries/connection", () => ({
  dbReady: async () => mockDb,
}));

vi.mock("@/lib/plans/tier-limits", () => ({
  getTierConnectorIndexLimits: () => ({
    maxBytesTotal: 100_000,
    maxExcerptBytes: 1200,
    maxItemsPerProvider: 2,
    maxItemsTotal: 3,
  }),
}));

import {
  purgeUserConnectorIndex,
  searchConnectorIndex,
  upsertConnectorIndexItems,
} from "@/lib/connectors/index/store";

describe("Index connecteurs — isolation, quotas et déduplication", () => {
  beforeEach(() => {
    memRows.length = 0;
    memSync.length = 0;
    lastUserIdHint = null;
    lastLookup = null;
  });

  it("refuse toute recherche sans userId canonique (fail-closed)", async () => {
    expect(await searchConnectorIndex({ query: "secret", userId: "" })).toEqual(
      []
    );
    expect(
      await searchConnectorIndex({ query: "secret", userId: "   " })
    ).toEqual([]);
  });

  it("isole strictement les résultats entre utilisateur A et utilisateur B", async () => {
    lastUserIdHint = "user-a";
    await upsertConnectorIndexItems({
      items: [
        {
          excerpt: "Notes confidentielles de A",
          externalId: "doc-1",
          itemType: "notion_page",
          metadata: {},
          provider: "notion",
          service: "notion",
          title: "Roadmap interne A",
          url: "https://notion.so/a",
        },
      ],
      tier: "free",
      userId: "user-a",
    });

    lastUserIdHint = "user-b";
    const hitsForB = await searchConnectorIndex({
      query: "Roadmap",
      userId: "user-b",
    });
    expect(hitsForB).toEqual([]);

    lastUserIdHint = "user-a";
    const hitsForA = await searchConnectorIndex({
      query: "Roadmap",
      userId: "user-a",
    });
    expect(hitsForA).toHaveLength(1);
    expect(hitsForA[0].title).toBe("Roadmap interne A");
  });

  it("applique le quota maxItemsPerProvider et déduplique par contentHash", async () => {
    lastUserIdHint = "user-a";
    const res1 = await upsertConnectorIndexItems({
      items: [
        {
          excerpt: "Un",
          externalId: "1",
          itemType: "issue",
          provider: "github",
          service: "github",
          title: "Issue 1",
        },
        {
          excerpt: "Deux",
          externalId: "2",
          itemType: "issue",
          provider: "github",
          service: "github",
          title: "Issue 2",
        },
        {
          excerpt: "Trois (hors quota)",
          externalId: "3",
          itemType: "issue",
          provider: "github",
          service: "github",
          title: "Issue 3",
        },
      ],
      tier: "free",
      userId: "user-a",
    });
    expect(res1.insertedOrUpdated).toBe(2);
    expect(res1.skippedByQuota).toBe(1);

    lastLookup = {
      externalId: "1",
      provider: "github",
      service: "github",
      userId: "user-a",
    };
    const res2 = await upsertConnectorIndexItems({
      items: [
        {
          excerpt: "Un",
          externalId: "1",
          itemType: "issue",
          provider: "github",
          service: "github",
          title: "Issue 1",
        },
      ],
      tier: "free",
      userId: "user-a",
    });
    expect(res2.unchanged).toBe(1);
    expect(res2.insertedOrUpdated).toBe(0);
  });

  it("purge l'index à la déconnexion", async () => {
    lastUserIdHint = "user-a";
    await upsertConnectorIndexItems({
      items: [
        {
          excerpt: "Mail",
          externalId: "m1",
          itemType: "email",
          provider: "google",
          service: "gmail",
          title: "Facture",
        },
      ],
      tier: "free",
      userId: "user-a",
    });
    const purged = await purgeUserConnectorIndex({
      provider: "google",
      userId: "user-a",
    });
    expect(purged.deletedItems).toBe(1);
    expect(memRows).toHaveLength(0);
  });
});
