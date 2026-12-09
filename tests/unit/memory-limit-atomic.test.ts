import { beforeEach, describe, expect, it, vi } from "vitest";

// BUG-M27 : le comptage du plafond et l'insertion vivaient dans deux requêtes
// distinctes. Deux ajouts concurrents pouvaient lire le même compteur et
// dépasser le plafond. `createMemoryWithinLimit` exécute désormais les deux
// dans une transaction protégée par `pg_advisory_xact_lock` : les créations
// d'une même portée sont sérialisées.

const dbState = vi.hoisted(() => ({
  executed: [] as string[],
  rows: [] as Record<string, unknown>[],
  // File d'attente : émule le verrou consultatif (une transaction à la fois).
  chain: Promise.resolve() as Promise<unknown>,
}));

vi.mock("@/lib/db/queries/connection", () => {
  const tx = {
    execute: async (query: unknown) => {
      const chunks = (query as { queryChunks?: unknown[] })?.queryChunks ?? [];
      const text = chunks
        .map((chunk) => {
          const value = (chunk as { value?: unknown })?.value;
          return Array.isArray(value) ? value.join("") : String(value ?? "");
        })
        .join("");
      dbState.executed.push(text);
    },
    insert: () => ({
      values: (values: Record<string, unknown>) => ({
        returning: async () => {
          const created = {
            ...values,
            createdAt: new Date(),
            id: `memory-${dbState.rows.length + 1}`,
            updatedAt: new Date(),
          };
          dbState.rows.push(created);
          return [created];
        },
      }),
    }),
    select: () => ({
      from: () => ({
        where: async () => [{ value: dbState.rows.length }],
      }),
    }),
  };

  const database = {
    transaction: (callback: (transaction: typeof tx) => Promise<unknown>) => {
      const run = dbState.chain.then(() => callback(tx));
      dbState.chain = run.catch(() => undefined);
      return run;
    },
  };

  return {
    _rawClient: null,
    dbReady: async () => database,
    getDb: async () => database,
  };
});

vi.mock("@/lib/db/queries/agents", () => ({
  getAgentById: async () => null,
}));

import { createMemoryWithinLimit } from "@/lib/db/queries/memories";

describe("Plafond de mémoire atomique (BUG-M27)", () => {
  beforeEach(() => {
    dbState.executed.length = 0;
    dbState.rows.length = 0;
    dbState.chain = Promise.resolve();
  });

  it("prend le verrou consultatif avant de compter et d'insérer", async () => {
    const outcome = await createMemoryWithinLimit({
      content: "L'utilisateur préfère le français.",
      limit: 5,
      userId: "user-1",
    });

    expect(outcome.status).toBe("created");
    expect(dbState.executed[0]).toContain("pg_advisory_xact_lock");
    expect(dbState.rows).toHaveLength(1);
  });

  it("n'insère rien quand le plafond est déjà atteint", async () => {
    dbState.rows.push({ content: "déjà présent", userId: "user-1" });

    const outcome = await createMemoryWithinLimit({
      content: "Une mémoire de trop.",
      limit: 1,
      userId: "user-1",
    });

    expect(outcome.status).toBe("limit_reached");
    expect(dbState.rows).toHaveLength(1);
  });

  it("n'accorde qu'une place à deux créations concurrentes", async () => {
    const results = await Promise.all([
      createMemoryWithinLimit({
        content: "Première mémoire concurrente.",
        limit: 1,
        userId: "user-1",
      }),
      createMemoryWithinLimit({
        content: "Seconde mémoire concurrente.",
        limit: 1,
        userId: "user-1",
      }),
    ]);

    const created = results.filter((result) => result.status === "created");
    const refused = results.filter(
      (result) => result.status === "limit_reached"
    );

    expect(created).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(dbState.rows).toHaveLength(1);
  });

  it("refuse un contenu vide sans ouvrir de transaction", async () => {
    const outcome = await createMemoryWithinLimit({
      content: "   ",
      limit: 5,
      userId: "user-1",
    });

    expect(outcome.status).toBe("empty_content");
    expect(dbState.executed).toHaveLength(0);
    expect(dbState.rows).toHaveLength(0);
  });
});
