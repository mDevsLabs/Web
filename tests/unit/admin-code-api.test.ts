import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
  DEFAULT_MAI_CODE_API_BASE,
  readStoredMaiDevApiConfig,
} from "../../apps/code/packages/auth/src/api-base";
import { runCodeApiManager } from "../../scripts/admin-code-api";
import {
  ADMIN_COMMANDS,
  findCommandByFlagOrCmd,
} from "../../scripts/admin-navigation";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-admin-code-api-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  process.exitCode = 0;
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { force: true, recursive: true });
    }
  }
});

describe("bun admin code api", () => {
  it("déclare la commande sans collision d'alias et la résout par commande et flags", () => {
    const byCmd = findCommandByFlagOrCmd(["code", "api", "local"]);
    expect(byCmd?.command.id).toBe("25");
    expect(byCmd?.command.optionalUsage).toBe(true);
    expect(byCmd?.params).toEqual(["local"]);

    expect(findCommandByFlagOrCmd(["--code-api", "prod"])?.params).toEqual([
      "prod",
    ]);
    expect(findCommandByFlagOrCmd(["--dev-api"])?.command.id).toBe("25");
    expect(findCommandByFlagOrCmd(["code-api"])?.command.id).toBe("25");

    const seenFlags = new Set<string>();
    const seenAliases = new Set<string>();
    for (const cmd of ADMIN_COMMANDS) {
      expect(seenFlags.has(cmd.flag)).toBe(false);
      seenFlags.add(cmd.flag);
      for (const alias of cmd.aliases) {
        expect(seenAliases.has(alias)).toBe(false);
        seenAliases.add(alias);
      }
    }
  });

  it("enregistre local, URL personnalisée, prod, puis réinitialise", async () => {
    const dir = makeTempDir();
    const env: Record<string, string | undefined> = {
      HOME: dir,
      MAI_CODE_DEV_API_FILE: path.join(dir, "dev-api.json"),
      XDG_DATA_HOME: path.join(dir, "data"),
    };
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await runCodeApiManager(undefined, ["local"], env);
    expect(readStoredMaiDevApiConfig(env)?.apiBase).toBe(
      DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE
    );

    await runCodeApiManager(undefined, ["https://preview.example.test"], env);
    expect(readStoredMaiDevApiConfig(env)?.apiBase).toBe(
      "https://preview.example.test/api/code"
    );

    await runCodeApiManager(undefined, ["prod"], env);
    expect(readStoredMaiDevApiConfig(env)?.apiBase).toBe(
      DEFAULT_MAI_CODE_API_BASE
    );

    await runCodeApiManager(undefined, ["reset"], env);
    expect(readStoredMaiDevApiConfig(env)).toBeNull();

    await runCodeApiManager(undefined, ["ftp://invalide"], env);
    expect(process.exitCode).toBe(1);
    expect(errSpy).toHaveBeenCalled();

    expect(logSpy).toHaveBeenCalled();
  });
});
