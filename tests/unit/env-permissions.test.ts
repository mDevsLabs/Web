import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  findInsecureEnvFiles,
  isEnvModeInsecure,
} from "@/lib/security/env-permissions";

/**
 * F-47 — un `.env` en `644` est lisible par tous les comptes locaux du poste :
 * `DATABASE_URL`, `MCP_ENCRYPTION_KEY` et `CRON_SECRET` y sont en clair.
 * Le mode attendu est `600`.
 */

describe("Permissions des fichiers .env", () => {
  it("détecte les bits de groupe et d'autres", () => {
    expect(isEnvModeInsecure(0o644)).toBe(true);
    expect(isEnvModeInsecure(0o640)).toBe(true);
    expect(isEnvModeInsecure(0o604)).toBe(true);
    expect(isEnvModeInsecure(0o600)).toBe(false);
    expect(isEnvModeInsecure(0o400)).toBe(false);
  });

  it("ne signale que les .env trop ouverts", () => {
    if (process.platform === "win32") {
      // Le mode POSIX n'existe pas sur Windows : la garde s'y abstient.
      expect(findInsecureEnvFiles(tmpdir())).toEqual([]);
      return;
    }

    const dir = mkdtempSync(path.join(tmpdir(), "mai-env-"));
    try {
      const ouvert = path.join(dir, ".env");
      const ferme = path.join(dir, ".env.local");
      const ignore = path.join(dir, "config.env");
      writeFileSync(ouvert, "SECRET=1\n");
      writeFileSync(ferme, "SECRET=2\n");
      writeFileSync(ignore, "SECRET=3\n");
      chmodSync(ouvert, 0o644);
      chmodSync(ferme, 0o600);
      chmodSync(ignore, 0o644);

      // `config.env` ne commence pas par `.env` : ce n'est pas la cible.
      expect(findInsecureEnvFiles(dir)).toEqual([ouvert]);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});
