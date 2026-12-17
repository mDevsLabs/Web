import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Invariants de planification et d'authentification des routes cron.
 */

const ROOT = resolve(import.meta.dirname, "..", "..");

describe("Cron — planification événementielle", () => {
  it("n'est déclenché par aucun workflow périodique (ni cron-master.yml ni vercel.json crons)", () => {
    // Aucun workflow GitHub Actions ni vercel.json ne doit déclencher `/api/cron/`:
    // l'ordonnancement de production est exclusivement événementiel via QStash
    // (`lib/cron/schedule.ts`) ou manuel (`scripts/cron/run-tick.mjs`).
    const dossiers = [".github/workflows"];
    const autorises = new Set<string>();
    const residuels: string[] = [];
    for (const dossier of dossiers) {
      for (const fichier of readdirSync(resolve(ROOT, dossier))) {
        if (!/\.ya?ml$/i.test(fichier) || autorises.has(fichier)) {
          continue;
        }
        const chemin = resolve(ROOT, dossier, fichier);
        if (readFileSync(chemin, "utf8").includes("/api/cron/")) {
          residuels.push(`${dossier}/${fichier}`);
        }
      }
    }
    expect(residuels).toEqual([]);

    const vercelConfig = JSON.parse(
      readFileSync(resolve(ROOT, "vercel.json"), "utf8")
    ) as { crons?: unknown };
    expect(vercelConfig.crons).toBeUndefined();
  });
});

describe("Cron — vérification de l'authentification (verifyCronAuth)", () => {
  it("accepte Authorization: Bearer <secret>", async () => {
    const { verifyCronAuth } = await import("@/lib/security/timing");
    const req = new Request("http://localhost/api/cron/agent", {
      headers: { authorization: "Bearer mon-super-secret" },
    });
    expect(verifyCronAuth(req, "mon-super-secret")).toBe(true);
  });

  it("accepte authorization: bearer <secret> insensible à la casse", async () => {
    const { verifyCronAuth } = await import("@/lib/security/timing");
    const req = new Request("http://localhost/api/cron/agent", {
      headers: { authorization: "bearer mon-super-secret" },
    });
    expect(verifyCronAuth(req, "mon-super-secret")).toBe(true);
  });

  it("accepte x-cron-secret", async () => {
    const { verifyCronAuth } = await import("@/lib/security/timing");
    const req = new Request("http://localhost/api/cron/agent", {
      headers: { "x-cron-secret": "mon-super-secret" },
    });
    expect(verifyCronAuth(req, "mon-super-secret")).toBe(true);
  });

  it("gère les guillemets résiduels dans l'environnement et les en-têtes", async () => {
    const { verifyCronAuth } = await import("@/lib/security/timing");
    const req1 = new Request("http://localhost/api/cron/agent", {
      headers: { authorization: 'Bearer "mon-super-secret"' },
    });
    expect(verifyCronAuth(req1, '"mon-super-secret"')).toBe(true);

    const req2 = new Request("http://localhost/api/cron/agent", {
      headers: { "x-cron-secret": '"mon-super-secret"' },
    });
    expect(verifyCronAuth(req2, '  "mon-super-secret"  ')).toBe(true);
  });

  it("rejette les faux secrets", async () => {
    const { verifyCronAuth } = await import("@/lib/security/timing");
    const req = new Request("http://localhost/api/cron/agent", {
      headers: { authorization: "Bearer faux-secret" },
    });
    expect(verifyCronAuth(req, "mon-super-secret")).toBe(false);
  });
});
