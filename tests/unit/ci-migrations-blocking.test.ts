import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * BUG-M17 (CWE-754) — le workflow tolérait l'échec des migrations et de la
 * garde de schéma (`continue-on-error: true`, `MIGRATIONS_STRICT: "false"`),
 * puis construisait et déployait. Une application incompatible avec le schéma
 * de production répondait 500 partout, avec un risque de corruption.
 *
 * Le workflow ne se déclenche plus sur pull request : il n'existe donc plus
 * de base preview partagée tolérée, `MIGRATIONS_STRICT` vaut toujours `true`.
 */

const workflow = readFileSync(
  path.join(process.cwd(), ".github/workflows/build.yml"),
  "utf8"
);

function stepBlock(name: string): string {
  const start = workflow.indexOf(`- name: ${name}`);
  expect(start, `étape introuvable : ${name}`).toBeGreaterThanOrEqual(0);
  const rest = workflow.slice(start + 1);
  const next = rest.indexOf("\n      - name:");
  return next === -1 ? rest : rest.slice(0, next);
}

describe("CI — les migrations bloquent le déploiement", () => {
  it("la migration n'est plus tolérée en échec", () => {
    const step = stepBlock("Migrer la base de données");
    expect(step).not.toContain("continue-on-error: true");
    expect(step).toContain("MIGRATIONS_STRICT");
  });

  it("MIGRATIONS_STRICT vaut toujours true (aucun déclenchement sur pull request)", () => {
    const step = stepBlock("Migrer la base de données");
    const line = step
      .split("\n")
      .find((ligne) => ligne.includes("MIGRATIONS_STRICT:"));
    expect(line).toBeTruthy();
    // Le trigger pull_request a été supprimé du workflow : plus aucune
    // branche conditionnelle ne peut produire `false`.
    expect(line).not.toContain("pull_request");
    expect(line).not.toContain("'false'");
    expect(line).toMatch(/MIGRATIONS_STRICT:\s*"true"/);
    expect(workflow).not.toContain("pull_request");
  });

  it("la garde de schéma n'est plus tolérée en échec", () => {
    const step = stepBlock("Garde de schéma après migration");
    expect(step).not.toContain("continue-on-error: true");
    expect(step).toContain("scripts/check-db-schema.mjs");
  });

  it("la garde s'exécute AVANT la construction et le déploiement", () => {
    const guard = workflow.indexOf("- name: Garde de schéma après migration");
    const build = workflow.indexOf("- name: Construire les artefacts Vercel");
    const deploy = workflow.indexOf("- name: Déployer sur Vercel");
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(build).toBeGreaterThan(guard);
    expect(deploy).toBeGreaterThan(build);
  });
});
