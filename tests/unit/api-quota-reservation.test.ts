/**
 * BUG-C02 — le quota API hebdomadaire n'était plus qu'un stub :
 * `reserveApiRequestQuota` renvoyait toujours une place libre et
 * `releaseApiRequestQuota` ne faisait rien. Ces tests chargent le module
 * racine par transpilation (comme `auth-register-policy.test.ts`) et vérifient
 * la réservation, le refus au plafond et la condition de remboursement.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

type Reservation = {
  limit: number;
  reason?: "account" | "key";
  remaining: number;
  reserved: boolean;
  used: number;
};

type QuotaModule = {
  releaseApiRequestQuota: (
    sql: unknown,
    apiKey: string,
    cost?: number
  ) => Promise<void>;
  reserveApiQuotaOrRefuse: (
    sql: unknown,
    params: Record<string, unknown>
  ) => Promise<{ status: string; [key: string]: unknown }>;
  reserveApiRequestQuota: (
    sql: unknown,
    params: Record<string, unknown>
  ) => Promise<Reservation>;
  shouldReleaseQuota: (params: {
    handlerDebited: boolean;
    handlerError: unknown;
    status: number;
  }) => boolean;
};

function loadQuotaModule(): QuotaModule {
  const source = readFileSync(path.join(ROOT, "api-quota.ts"), "utf8");
  const { code } = transformSync(source, {
    format: "cjs",
    loader: "ts",
    sourcefile: "api-quota.ts",
    target: "es2022",
  });
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  runInNewContext(code, {
    console: { error: () => undefined },
    exports: mod.exports,
    module: mod,
    require: () => {
      throw new Error("api-quota.ts ne doit avoir aucune dépendance runtime.");
    },
  });
  return mod.exports as unknown as QuotaModule;
}

/**
 * Client SQL factice. Le tag renvoie un thenable : la requête n'est exécutée
 * qu'au moment de l'`await`, ce qui permet au faux verrou de sérialiser deux
 * réservations concurrentes.
 */
function makeSql(
  responses: unknown[],
  options: { transaction?: boolean } = {}
) {
  let index = 0;
  const executed: string[] = [];
  const tag: any = (strings: TemplateStringsArray) => ({
    // biome-ignore lint/suspicious/noThenProperty: thenable factice — la requête doit rester paresseuse jusqu'à l'`await` pour que le faux verrou sérialise les réservations.
    then(resolve: (value: unknown) => void) {
      executed.push(strings.join("?"));
      resolve(responses[index++] ?? []);
    },
  });
  if (options.transaction) {
    tag.transaction = async (batch: unknown[]) => {
      const results: unknown[] = [];
      for (const query of batch) {
        results.push(await query);
      }
      return results;
    };
  }
  return { sql: tag, executed };
}

const params = {
  apiKey: "mai-cle-test",
  cost: 1,
  limit: 10,
  userId: "compte-1",
  weekStartStr: "2026-12-07",
};

describe("réservation du quota API", () => {
  it("réserve une place et calcule un remaining exact", async () => {
    const { sql } = makeSql(
      [[], [], [{ new_key_count: 10, status: "reserved", used: 9 }]],
      { transaction: true }
    );
    const reservation = await loadQuotaModule().reserveApiRequestQuota(sql, {
      ...params,
      limit: 10,
    });
    expect(reservation).toEqual({
      limit: 10,
      remaining: 0,
      reserved: true,
      used: 10,
    });
  });

  it("refuse quand le plafond du compte est atteint (429 côté middleware)", async () => {
    const { sql } = makeSql(
      [[], [], [{ new_key_count: null, status: "account", used: 500 }]],
      { transaction: true }
    );
    const gate = await loadQuotaModule().reserveApiQuotaOrRefuse(sql, {
      ...params,
      limit: 500,
    });
    expect(gate.status).toBe("account_exhausted");
    expect(gate.used).toBe(500);
  });

  it("distingue l'épuisement de la clé de celui du compte", async () => {
    const { sql } = makeSql(
      [[], [], [{ new_key_count: null, status: "key", used: 12 }]],
      { transaction: true }
    );
    const reservation = await loadQuotaModule().reserveApiRequestQuota(
      sql,
      params
    );
    expect(reservation.reserved).toBe(false);
    expect(reservation.reserved ? null : reservation.reason).toBe("key");
  });

  it("sérialise deux réservations concurrentes à la dernière place", async () => {
    const state = { used: 0 };
    let tail: Promise<unknown> = Promise.resolve();
    const tag: any = (strings: TemplateStringsArray) => ({
      // biome-ignore lint/suspicious/noThenProperty: thenable factice — l'état n'est muté qu'à l'`await`, ce qui est justement ce que le test sérialise.
      then(resolve: (value: unknown) => void) {
        const text = strings.join("?");
        if (
          text.includes("pg_advisory_xact_lock") ||
          text.includes("SET request_count = 0")
        ) {
          resolve([]);
          return;
        }
        const usedBefore = state.used;
        const status = usedBefore + 1 > 1 ? "account" : "reserved";
        if (status === "reserved") {
          state.used += 1;
        }
        resolve([{ new_key_count: state.used, status, used: usedBefore }]);
      },
    });
    tag.transaction = (batch: unknown[]) => {
      const run = tail.then(async () => {
        const results: unknown[] = [];
        for (const query of batch) {
          results.push(await query);
        }
        return results;
      });
      tail = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    };

    const module = loadQuotaModule();
    const [first, second] = await Promise.all([
      module.reserveApiRequestQuota(tag, { ...params, limit: 1 }),
      module.reserveApiRequestQuota(tag, { ...params, limit: 1 }),
    ]);
    expect([first.reserved, second.reserved].filter(Boolean)).toHaveLength(1);
    expect(state.used).toBe(1);
  });
});

describe("remboursement de la réservation", () => {
  const { shouldReleaseQuota } = loadQuotaModule();

  it("ne rembourse jamais un succès 200, 201 ou 204", () => {
    for (const status of [200, 201, 204]) {
      expect(
        shouldReleaseQuota({
          handlerDebited: false,
          handlerError: null,
          status,
        })
      ).toBe(false);
    }
  });

  it("rembourse les erreurs 4xx/5xx et les exceptions", () => {
    for (const status of [400, 401, 429, 500]) {
      expect(
        shouldReleaseQuota({
          handlerDebited: false,
          handlerError: null,
          status,
        })
      ).toBe(true);
    }
    expect(
      shouldReleaseQuota({
        handlerDebited: false,
        handlerError: new Error("boom"),
        status: 200,
      })
    ).toBe(true);
  });

  it("ne double pas le remboursement quand le handler a débité", () => {
    expect(
      shouldReleaseQuota({
        handlerDebited: true,
        handlerError: null,
        status: 200,
      })
    ).toBe(true);
  });
});

describe("BUG-C02 — garde-fous statiques", () => {
  it("le middleware rembourse sur status >= 400, pas sur status !== 200", () => {
    // La décision vit dans `shouldReleaseQuota` (`api-quota.ts`) depuis que le
    // middleware la délègue : c'est là que le seuil doit être vérifié.
    const code = readFileSync(path.join(ROOT, "api-quota.ts"), "utf8");
    expect(code).toContain("status >= 400");
    expect(code).not.toContain("status !== 200");
  });

  it("la réservation utilise un verrou consultatif et une période hebdomadaire", () => {
    const code = readFileSync(path.join(ROOT, "api-quota.ts"), "utf8");
    expect(code).toContain("pg_advisory_xact_lock");
    expect(code).toContain("usage_period_start");
    expect(code).toContain("GREATEST(request_count -");
  });
});
