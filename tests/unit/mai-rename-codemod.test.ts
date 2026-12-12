import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCodemod } from "../../tools/mai-rename/codemod.mjs";

const tempDirs: string[] = [];

function makeTempTree(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mai-rename-test-"));
  tempDirs.push(root);
  for (const [relPath, content] of Object.entries(files)) {
    const abs = path.join(root, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("codemod mai-rename", () => {
  it("renomme les imports, symboles, chemins, variables d'env et préserve les dépendances externes", () => {
    const root = makeTempTree({
      LICENSE: "MIT Copyright (c) 2025 opencode\n",
      "package.json": JSON.stringify(
        {
          name: "opencode",
          dependencies: {
            "@opencode/core": "workspace:*",
            "@opencode/pty": "0.6.0",
            "@brendonovich/vite-plugin-opencode": "0.1.3",
          },
          patchedDependencies: {
            "@brendonovich/vite-plugin-opencode@0.1.3":
              "patches/@brendonovich%2Fvite-plugin-opencode@0.1.3.patch",
          },
        },
        null,
        2
      ),
      "patches/@brendonovich%2Fvite-plugin-opencode@0.1.3.patch":
        "diff --git a/dist/index.js b/dist/index.js\n",
      "patches/install-korean-ime-fix.sh": "#!/bin/sh\necho opencode\n",
      "packages/cli/bin/opencode.cjs":
        'const env = process.env.OPENCODE_BIN_PATH;\nconst dir = "~/.config/opencode/opencode.jsonc";\n',
      "packages/core/src/plugin/skill/opencode/guide.md":
        "# OpenCode\nVoir https://opencode.ai/config.json et opencode://open\n",
      "packages/desktop/electron-builder.config.ts":
        'export const appId = "ai.opencode.desktop";\n',
      "services/site/index.ts": "// hors périmètre\n",
    });

    const first = runCodemod({ dir: root, applyDenylistFlag: true });
    expect(first.ok).toBe(true);
    expect(first.changed).toBe(true);
    expect(first.removedPaths).toContain("services");
    expect(first.removedPaths).toContain("patches/install-korean-ime-fix.sh");

    // LICENSE intacte
    expect(fs.readFileSync(path.join(root, "LICENSE"), "utf8")).toBe(
      "MIT Copyright (c) 2025 opencode\n"
    );

    // package.json renommé mais littéraux externes préservés
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    );
    expect(pkg.name).toBe("mai");
    expect(pkg.dependencies["@mdevs/mai-core"]).toBe("workspace:*");
    expect(pkg.dependencies["@opencode/pty"]).toBe("0.6.0");
    expect(pkg.dependencies["@brendonovich/vite-plugin-opencode"]).toBe(
      "0.1.3"
    );
    expect(
      fs.existsSync(
        path.join(
          root,
          "patches/@brendonovich%2Fvite-plugin-opencode@0.1.3.patch"
        )
      )
    ).toBe(true);

    // Binaire, env et chemins renommés
    const cliBin = fs.readFileSync(
      path.join(root, "packages/cli/bin/mai.cjs"),
      "utf8"
    );
    expect(cliBin).toContain("MAI_CODE_BIN_PATH");
    expect(cliBin).toContain("~/.config/mai/mai.jsonc");

    // Dossier opencode -> mai et URL/schéma URI
    const guide = fs.readFileSync(
      path.join(root, "packages/core/src/plugin/skill/mai/guide.md"),
      "utf8"
    );
    expect(guide).toContain("mAI Code");
    expect(guide).toContain(
      "https://mai-officiel.vercel.app/schemas/mai-code.json"
    );
    expect(guide).toContain("mai-code://open");

    const desktopCfg = fs.readFileSync(
      path.join(root, "packages/desktop/electron-builder.config.ts"),
      "utf8"
    );
    expect(desktopCfg).toContain("app.mai.officiel.code");

    // Services purgés par la denylist
    expect(fs.existsSync(path.join(root, "services"))).toBe(false);
    expect(
      fs.existsSync(path.join(root, "patches/install-korean-ime-fix.sh"))
    ).toBe(false);
  });

  it("est strictement idempotent sur un arbre déjà renommé", () => {
    const root = makeTempTree({
      "packages/core/src/index.ts":
        'import { x } from "@opencode/util";\nexport const OPEN_CFG = process.env.OPENCODE_CONFIG;\nexport class OpenCodeApp {}\n',
      "packages/desktop/resources/linux/opencode-desktop.desktop":
        "Name=OpenCode\nExec=/opt/OpenCode/ai.opencode\n",
    });

    const pass1 = runCodemod({ dir: root, applyDenylistFlag: true });
    expect(pass1.changed).toBe(true);

    const pass2 = runCodemod({ dir: root, applyDenylistFlag: true });
    expect(pass2.changed).toBe(false);
    expect(pass2.removedPaths).toEqual([]);
    expect(pass2.updatedFiles).toEqual([]);
    expect(pass2.renamedPaths).toEqual([]);

    const checkResult = runCodemod({
      dir: root,
      applyDenylistFlag: true,
      check: true,
    });
    expect(checkResult.ok).toBe(true);
    expect(checkResult.changed).toBe(false);
  });
});
