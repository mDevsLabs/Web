import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Le verbe HTTP du planificateur contre les exportations de la route.
 *
 * Le planificateur est le val CRON `cron.ts` : il doit appeler chaque route
 * avec le verbe qu'elle exporte. Un GET sur une route POST reçoit un 405 ;
 * l'isolation par tick masque l'échec et le tick ne s'exécute jamais.
 *
 * Le test relie les deux artefacts, comme `botid-client-routes.test.ts` relie le
 * client d'instrumentation à ses routes : ni l'un ni l'autre n'est faux seul,
 * c'est leur accord qui porte la vérité.
 */

const ROOT = resolve(import.meta.dirname, "..", "..");
const VAL = resolve(ROOT, "cron.ts");

type Appel = { endpoint: string; methode: "DELETE" | "GET" | "POST" | "PUT" };

/**
 * Chaque descripteur de tick du val : `{ budgetMs, method, path }`. Le verbe est
 * explicite partout, y compris pour Vibe — un GET déduit d'un `fetch` sans
 * `method` serait un faux négatif exactement comme le `curl` sans `-X` l'était.
 */
function appelsDuVal(): Appel[] {
  const source = readFileSync(VAL, "utf8");
  const appels: Appel[] = [];
  for (const bloc of source.matchAll(/\{[^{}]*\bpath:[^{}]*\}/g)) {
    const endpoint = /path:\s*"(\/api\/cron\/[a-z-]+)"/.exec(bloc[0])?.[1];
    const methode = /method:\s*"(GET|POST)"/.exec(bloc[0])?.[1];
    if (endpoint && methode) {
      appels.push({ endpoint, methode: methode as Appel["methode"] });
    }
  }
  return appels;
}

const APPELS = appelsDuVal();

describe("Cron — le val appelle bien des routes qui l'écoutent", () => {
  it("trouve au moins quatre appels de tick dans le val", () => {
    // Garde du test lui-même : un motif qui ne matche plus rien le ferait passer
    // à vide, ce qui est pire que son absence.
    expect(APPELS.length).toBeGreaterThanOrEqual(4);
    expect(new Set(APPELS.map((appel) => appel.endpoint))).toEqual(
      new Set([
        "/api/cron/agent",
        "/api/cron/notifications",
        "/api/cron/planning",
        "/api/cron/quizzly",
        "/api/cron/vibe",
      ])
    );
  });

  it.each(APPELS.map((appel) => [appel.methode, appel.endpoint] as const))(
    "%s %s est exporté par la route",
    (methode, endpoint) => {
      const nom = endpoint.split("/").pop() ?? "";
      const fichier = resolve(ROOT, `app/api/cron/${nom}/route.ts`);
      expect(existsSync(fichier), `route absente : ${endpoint}`).toBe(true);
      const source = readFileSync(fichier, "utf8");
      expect(
        new RegExp(`export\\s+async\\s+function\\s+${methode}\\s*\\(`).test(
          source
        ),
        `${endpoint} n'exporte pas ${methode} — le val recevra 405`
      ).toBe(true);
    }
  );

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

  it("cron.ts documente l'architecture QStash/manuelle et n'incite pas au cron périodique", () => {
    const source = readFileSync(VAL, "utf8");
    expect(source).toContain("STATUT : DÉSACTIVÉ");
    expect(source).toContain("lib/cron/schedule.ts");
    expect(source).toContain("scripts/cron/run-tick.mjs");
    expect(source).not.toContain("INSTALLATION CÔTÉ VAL TOWN");
    expect(source).not.toContain("LA CADENCE RESTE DE 5 MINUTES");
  });

  it("expose les deux entrées attendues par un déclencheur CRON Val Town", () => {
    const source = readFileSync(VAL, "utf8");
    expect(source).toMatch(/export\s+async\s+function\s+cronValHandler\s*\(/);
    expect(source).toMatch(/export\s+default\s+async\s+function/);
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
