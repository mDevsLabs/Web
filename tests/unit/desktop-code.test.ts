import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getAppPath: () => "/mock/app",
    getPath: (name: string) => (name === "home" ? "/mock/home" : "/tmp"),
    getVersion: () => "0.9.7",
    isPackaged: false,
  },
  BrowserWindow: class {},
  ipcMain: { handle: vi.fn(), on: vi.fn() },
  shell: { openExternal: vi.fn() },
}));

describe("mAI Desktop — intégration mAI Code (apps/code) et CLI (@mdevs/cli)", () => {
  const dirsToClean: string[] = [];

  afterEach(() => {
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("prépare les candidats exécutables mAI Code multiplateformes et supprime les clés tierces", async () => {
    // Chargement dynamique via variable pour isoler le typecheck Web des dépendances natives Electron.
    const codeLauncherModule = "../../apps/desktop/src/code-launcher";
    const {
      resolveCodeApiBase,
      resolveCodeExecutableCandidates,
      sanitizeCodeChildEnv,
    } = (await import(codeLauncherModule)) as {
      resolveCodeApiBase: (env?: Record<string, string | undefined>) => string;
      resolveCodeExecutableCandidates: (
        root: string,
        platform?: NodeJS.Platform
      ) => string[];
      sanitizeCodeChildEnv: (
        source: Record<string, string | undefined>
      ) => Record<string, string | undefined>;
    };

    expect(resolveCodeExecutableCandidates("/res/code", "linux")).toContain(
      "/res/code/app.mai.officiel.code"
    );
    expect(resolveCodeExecutableCandidates("/res/code", "win32")).toContain(
      path.join("/res/code", "mAICLI.exe")
    );
    expect(resolveCodeExecutableCandidates("/res/code", "win32")).toContain(
      path.join("/res/code", "mAI Code.exe")
    );
    expect(resolveCodeExecutableCandidates("/res/code", "darwin")).toContain(
      path.join("/res/code", "mAICLI.app", "Contents", "MacOS", "mAICLI")
    );
    expect(resolveCodeExecutableCandidates("/res/code", "darwin")).toContain(
      path.join("/res/code", "mAI Code.app", "Contents", "MacOS", "mAI Code")
    );

    const cleaned = sanitizeCodeChildEnv({
      ANTHROPIC_API_KEY: "sk-ant-secret",
      ELECTRON_RUN_AS_NODE: "1",
      MAI_CODE_API_BASE: "https://mai-officiel.vercel.app/api/code",
      OPENAI_API_KEY: "sk-openai-secret",
      OPENCODE_API_KEY: "sk-opencode",
      OPENROUTER_API_KEY: "sk-or",
      PATH: "/usr/bin",
    });

    expect(cleaned.OPENAI_API_KEY).toBeUndefined();
    expect(cleaned.ANTHROPIC_API_KEY).toBeUndefined();
    expect(cleaned.OPENROUTER_API_KEY).toBeUndefined();
    expect(cleaned.OPENCODE_API_KEY).toBeUndefined();
    expect(cleaned.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(cleaned.MAI_CODE_API_BASE).toBe(
      "https://mai-officiel.vercel.app/api/code"
    );
    expect(cleaned.PATH).toBe("/usr/bin");

    expect(resolveCodeApiBase({})).toBe(
      "https://mai-officiel.vercel.app/api/code"
    );
    expect(
      resolveCodeApiBase({
        MAI_CODE_API_BASE: "http://127.0.0.1:3000/api/code/",
      })
    ).toBe("http://127.0.0.1:3000/api/code");
  });

  it("refuse le lancement de mAI Code sans session mAI valide", async () => {
    const codeLauncherModule = "../../apps/desktop/src/code-launcher";
    const { launchCode } = (await import(codeLauncherModule)) as {
      launchCode: (options: {
        sessionToken: string;
        workspacePath?: string;
      }) => Promise<{ error?: string; success: boolean }>;
    };

    const empty = await launchCode({ sessionToken: "" });
    expect(empty.success).toBe(false);
    expect(empty.error).toContain("Connectez-vous à votre compte mAI");

    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString(
      "base64url"
    );
    const body = Buffer.from(
      JSON.stringify({
        sub: "u1",
        exp: Math.floor(Date.now() / 1000) - 60,
      })
    ).toString("base64url");
    const expired = await launchCode({
      sessionToken: `${header}.${body}.sig`,
    });
    expect(expired.success).toBe(false);
    expect(expired.error).toContain("Connectez-vous");
  });

  it("résout le binaire mAI CLI embarqué avant le PATH global", async () => {
    const cliWindowModule = "../../apps/desktop/src/cli-window";
    const { resolveBundledCliCandidates } = (await import(cliWindowModule)) as {
      resolveBundledCliCandidates: (options?: {
        appPath?: string;
        arch?: string;
        isPackaged?: boolean;
        platform?: NodeJS.Platform;
        resourcesPath?: string;
      }) => string[];
    };

    expect(
      resolveBundledCliCandidates({
        arch: "x64",
        isPackaged: true,
        platform: "linux",
        resourcesPath: "/opt/mAI/resources",
      })
    ).toEqual(["/opt/mAI/resources/cli/bin/mai"]);

    expect(
      resolveBundledCliCandidates({
        arch: "arm64",
        isPackaged: true,
        platform: "win32",
        resourcesPath: "C:\\Program Files\\mAI\\resources",
      })
    ).toEqual([
      path.join("C:\\Program Files\\mAI\\resources", "cli", "bin", "mai.exe"),
    ]);

    const devCandidates = resolveBundledCliCandidates({
      appPath: "/repo/apps/desktop",
      arch: "x64",
      isPackaged: false,
      platform: "linux",
    });
    expect(devCandidates).toContain("/repo/apps/desktop/build/cli-x64/bin/mai");
    expect(devCandidates).toContain(
      "/repo/apps/code/packages/cli/dist/bin/mai"
    );
  });

  it("le hook check-code.mjs valide build/code-x64 et build/cli-x64 en version 0.9.8", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-desktop-check-"));
    dirsToClean.push(tmp);

    fs.writeFileSync(
      path.join(tmp, "package.json"),
      JSON.stringify({ name: "@mdevs/desktop", version: "0.9.8" }),
      "utf8"
    );
    const codeDir = path.join(tmp, "build/code-x64");
    const cliDir = path.join(tmp, "build/cli-x64/bin");
    fs.mkdirSync(path.join(codeDir, "resources"), { recursive: true });
    fs.mkdirSync(cliDir, { recursive: true });
    fs.writeFileSync(
      path.join(codeDir, "app.mai.officiel.code"),
      "elf",
      "utf8"
    );
    fs.writeFileSync(path.join(codeDir, "resources/app.asar"), "asar", "utf8");
    fs.writeFileSync(
      path.join(codeDir, "code-version.json"),
      JSON.stringify({ version: "0.9.8" }),
      "utf8"
    );
    fs.writeFileSync(path.join(cliDir, "mai"), "binary", "utf8");
    fs.writeFileSync(
      path.join(tmp, "build/cli-x64/cli-version.json"),
      JSON.stringify({ version: "0.9.8" }),
      "utf8"
    );

    const { default: checkCode } = await import(
      "@/apps/desktop/scripts/check-code.mjs"
    );
    await expect(
      checkCode({
        arch: 1,
        electronPlatformName: "linux",
        packager: { projectDir: tmp },
      })
    ).resolves.toBeUndefined();

    fs.rmSync(path.join(cliDir, "mai"));
    await expect(
      checkCode({
        arch: 1,
        electronPlatformName: "linux",
        packager: { projectDir: tmp },
      })
    ).rejects.toThrow("Binaire mAI CLI introuvable");
  });
});
