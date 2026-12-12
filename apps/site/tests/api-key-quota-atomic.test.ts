import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// BUG-M14 : le couple « lire la somme puis incrémenter » laissait passer N
// requêtes simultanées au seuil. La réservation doit être une instruction
// conditionnelle unique, sérialisée par compte, et son résultat (nombre de
// lignes retournées) doit trancher.

function readManager(): string {
  return readFileSync(
    fileURLToPath(new URL("../lib/api-key-manager.ts", import.meta.url)),
    "utf8"
  );
}

describe("réservation de quota API", () => {
  it("sérialise par compte et conditionne l'incrément à la somme relue", () => {
    const source = readManager();

    expect(source).toContain("pg_advisory_xact_lock");
    expect(source).toContain("t.total < ${tierLimit}");
    expect(source).toContain("RETURNING k.api_key");
    expect(source).toContain("rows.length === 1");
  });

  it("ne revient pas au contrôle lecture-puis-incrément", () => {
    const source = readManager();

    expect(source).not.toContain("totalRequests >= tierLimit");
    expect(source).not.toContain("globalRequestCount >= tierLimit");
    // L'ancien incrément inconditionnel ne doit plus exister.
    expect(source).not.toMatch(
      /UPDATE mprojects_api_keys\s+SET request_count = request_count \+ 1/
    );
  });
});
