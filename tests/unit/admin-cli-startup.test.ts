import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const ADMIN_SCRIPT = path.join(ROOT, "scripts", "admin.ts");

describe("Démarrage du CLI scripts/admin.ts hors Next.js", () => {
  it("affiche l'aide sans déclencher la garde server-only", () => {
    const result = spawnSync(
      process.execPath,
      [TSX_CLI, ADMIN_SCRIPT, "--help"],
      {
        cwd: ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          NO_COLOR: "1",
        },
        timeout: 15_000,
      }
    );

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain("Client Component module");
    expect(result.stdout).toContain("mAI  /  Administration");
  });
});
