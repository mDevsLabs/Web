import { describe, expect, test } from "bun:test"
import fsp from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { buildPublicNpmManifest, prepareNpmStaging } from "../script/pack-npm.mjs"

const require = createRequire(import.meta.url)
const wrapper = require("../bin/mai.cjs") as {
  resolveBinaryCandidates: (options?: Record<string, unknown>) => string[]
  resolveLaunchTarget: (options?: Record<string, unknown>) => {
    type: string
    path?: string
    entry?: string
    cwd?: string
  }
  resolveTargetNames: (platform?: NodeJS.Platform, arch?: string) => string[]
  sanitizeChildEnv: (env?: NodeJS.ProcessEnv) => NodeJS.ProcessEnv
}

describe("@mdevs/cli wrapper & pack-npm", () => {
  test("sanitizeChildEnv supprime les clés API tierces et conserve les variables mAI", () => {
    const cleaned = wrapper.sanitizeChildEnv({
      PATH: "/usr/bin",
      MAI_SESSION_TOKEN: "mai_tok_123",
      MAI_CODE_API_BASE: "https://mai-officiel.vercel.app/api/code",
      OPENAI_API_KEY: "sk-openai",
      OPENAI_ORG_ID: "org-123",
      OPENROUTER_API_KEY: "sk-or-123",
      ANTHROPIC_API_KEY: "sk-ant-123",
      GOOGLE_API_KEY: "AIza-123",
      GEMINI_API_KEY: "gem-123",
      AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com",
    })

    expect(cleaned.PATH).toBe("/usr/bin")
    expect(cleaned.MAI_SESSION_TOKEN).toBe("mai_tok_123")
    expect(cleaned.MAI_CODE_API_BASE).toBe("https://mai-officiel.vercel.app/api/code")
    expect(cleaned.OPENAI_API_KEY).toBeUndefined()
    expect(cleaned.OPENAI_ORG_ID).toBeUndefined()
    expect(cleaned.OPENROUTER_API_KEY).toBeUndefined()
    expect(cleaned.ANTHROPIC_API_KEY).toBeUndefined()
    expect(cleaned.GOOGLE_API_KEY).toBeUndefined()
    expect(cleaned.GEMINI_API_KEY).toBeUndefined()
    expect(cleaned.AZURE_OPENAI_ENDPOINT).toBeUndefined()
  })

  test("resolveLaunchTarget priorise MAI_CODE_BIN_PATH puis bin/.mai puis le fallback Bun", () => {
    const pkgDir = path.resolve("/fake/cli")
    const binDir = path.join(pkgDir, "bin")
    const cachedExe = process.platform === "win32" ? path.join(binDir, ".mai.exe") : path.join(binDir, ".mai")

    const explicit = wrapper.resolveLaunchTarget({
      scriptDir: binDir,
      env: { MAI_CODE_BIN_PATH: "/custom/mai-bin" },
      exists: (p: string) => p === path.resolve("/custom/mai-bin"),
    })
    expect(explicit).toEqual({
      type: "binary",
      path: path.resolve("/custom/mai-bin"),
    })

    const missingExplicit = wrapper.resolveLaunchTarget({
      scriptDir: binDir,
      env: { MAI_CODE_BIN_PATH: "/missing/mai-bin" },
      exists: () => false,
    })
    expect(missingExplicit.type).toBe("missing-env-binary")

    const cached = wrapper.resolveLaunchTarget({
      scriptDir: binDir,
      env: {},
      exists: (p: string) => p === cachedExe,
    })
    expect(cached).toEqual({ type: "binary", path: cachedExe })

    const dev = wrapper.resolveLaunchTarget({
      scriptDir: binDir,
      env: {},
      exists: (p: string) => p === path.join(pkgDir, "src", "index.ts"),
    })
    expect(dev).toEqual({
      type: "bun-dev",
      entry: path.join(pkgDir, "src", "index.ts"),
      cwd: pkgDir,
    })
  })

  test("prepareNpmStaging produit un manifeste npm autonome sans dépendances workspace", async () => {
    const pkgDir = path.resolve(import.meta.dir, "..")
    const pkgJson = JSON.parse(await fsp.readFile(path.join(pkgDir, "package.json"), "utf8")) as Record<string, unknown>

    const manifest = buildPublicNpmManifest(pkgJson)
    expect(manifest.name).toBe("@mdevs/cli")
    expect(manifest.version).toBe(pkgJson.version)
    expect(manifest.dependencies).toBeUndefined()
    expect(manifest.devDependencies).toBeUndefined()
    expect(manifest.exports).toBeUndefined()
    expect(manifest.bin).toEqual({ mai: "./bin/mai.cjs" })
    expect(manifest.scripts).toEqual({
      postinstall: "node ./script/postinstall.mjs",
    })

    const tmpStage = await fsp.mkdtemp(path.join(os.tmpdir(), "mai-cli-stage-test-"))
    try {
      const result = await prepareNpmStaging({ pkgDir, stagingDir: tmpStage })
      const writtenPkg = JSON.parse(await fsp.readFile(path.join(result.stagingDir, "package.json"), "utf8")) as Record<
        string,
        unknown
      >
      expect(writtenPkg.dependencies).toBeUndefined()
      expect(await fsp.stat(path.join(result.stagingDir, "bin", "mai.cjs"))).toBeTruthy()
      expect(await fsp.stat(path.join(result.stagingDir, "script", "postinstall.mjs"))).toBeTruthy()
      expect(await fsp.stat(path.join(result.stagingDir, "LICENSE"))).toBeTruthy()
      expect(await fsp.stat(path.join(result.stagingDir, "NOTICE.md"))).toBeTruthy()
      expect(await fsp.stat(path.join(result.stagingDir, "README.md"))).toBeTruthy()
    } finally {
      await fsp.rm(tmpStage, { recursive: true, force: true })
    }
  })
})
