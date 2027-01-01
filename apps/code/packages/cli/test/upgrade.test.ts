import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import {
  applyMaiUpdate,
  buildCliRestartSpec,
  cleanupStaleUpgradeBackups,
  detectInstallMethod,
  resolveCliAssetName,
  verifyArchiveIntegrity,
} from "../src/services/updater"
import { MAI_CODE_VERSION } from "../src/version"
import { renderHelp } from "./fixture/help"

describe("commande upgrade / update", () => {
  test("appears in help and queries mDevsLabs/Web releases without contacting upstream", async () => {
    const [root, help] = await Promise.all([renderHelp(["--help"]), renderHelp(["upgrade", "--help"])])
    expect(root.exitCode).toBe(0)
    expect(root.stdout).toContain("upgrade")
    expect(help.exitCode).toBe(0)

    const major = Number.parseInt(MAI_CODE_VERSION.split(".")[0] ?? "1", 10) || 1
    const nextVersion = `${major + 1}.0.0`

    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        return Response.json({
          tag_name: `v${nextVersion}`,
          html_url: `https://github.com/mDevsLabs/Web/releases/tag/v${nextVersion}`,
        })
      },
    })

    try {
      const child = Bun.spawn([process.execPath, "run", "src/index.ts", "upgrade"], {
        cwd: path.join(import.meta.dir, ".."),
        stdin: "ignore",
        env: {
          ...process.env,
          MAI_CODE_RELEASES_URL: `http://127.0.0.1:${server.port}`,
          NO_PROXY: "127.0.0.1,localhost,::1",
          no_proxy: "127.0.0.1,localhost,::1",
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ])
      expect(exitCode).toBe(0)
      expect(stderr).toBe("")
      expect(stdout).toContain(nextVersion)
      expect(stdout).toContain("mAI Desktop")
      expect(stdout).toContain("install.sh")
    } finally {
      server.stop(true)
    }
  }, 30_000)

  test("détection de méthode curl et auto-mise à jour atomique avec vérification SHA-256", async () => {
    expect(detectInstallMethod("/home/user/.mai/bin/mai", "")).toBe("curl")
    expect(detectInstallMethod("/usr/bin/bun", "src/index.ts")).toBeUndefined()
    expect(resolveCliAssetName("linux", "x64")).toBe("mai-cli-linux-x64-baseline.tar.gz")
    expect(resolveCliAssetName("linux", "arm64")).toBe("mai-cli-linux-arm64.tar.gz")
    expect(resolveCliAssetName("darwin", "x64")).toBe("mai-cli-darwin-x64.tar.gz")

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-updater-curl-"))
    const installDir = path.join(tmp, ".mai", "bin")
    const pkgSrcDir = path.join(tmp, "pkg")
    const assetName = resolveCliAssetName(process.platform, process.arch)!
    const binName = process.platform === "win32" ? "mai.exe" : "mai"
    const installedBin = path.join(installDir, binName)

    fs.mkdirSync(installDir, { recursive: true })
    fs.mkdirSync(pkgSrcDir, { recursive: true })
    fs.writeFileSync(installedBin, "#!/bin/sh\necho 'mai v0.9.7'\n", "utf8")
    fs.writeFileSync(path.join(pkgSrcDir, binName), "#!/bin/sh\necho 'mai v0.9.9'\n", "utf8")

    const archivePath = path.join(tmp, assetName)
    if (assetName.endsWith(".zip")) {
      // Sur Windows, on crée le .zip via ZipFile (sans interpolation de chemin ni mode silencieux).
      const archive = spawnSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:MAI_ZIP_SRC, $env:MAI_ZIP_DEST)",
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            MAI_ZIP_SRC: pkgSrcDir,
            MAI_ZIP_DEST: archivePath,
          },
        },
      )
      expect(archive.status).toBe(0)
    } else {
      const tar = spawnSync("tar", ["-czf", archivePath, "-C", pkgSrcDir, binName], { encoding: "utf8" })
      expect(tar.status).toBe(0)
    }

    const archiveBytes = fs.readFileSync(archivePath)
    const sha256 = crypto.createHash("sha256").update(archiveBytes).digest("hex")
    expect(verifyArchiveIntegrity(archiveBytes, sha256, archiveBytes.byteLength).ok).toBe(true)
    expect(verifyArchiveIntegrity(archiveBytes, "0".repeat(64), archiveBytes.byteLength).ok).toBe(false)

    let serveBadSha = false
    const handler = async (input: string | URL | Request): Promise<Response> => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
      if (url.pathname === "/manifest") {
        return Response.json({
          files: [{ name: assetName, sha256: serveBadSha ? "f".repeat(64) : sha256, size: archiveBytes.byteLength }],
        })
      }
      if (url.pathname === "/asset") {
        return new Response(archiveBytes)
      }
      return Response.json({
        tag_name: "v0.9.9",
        html_url: "https://github.com/mDevsLabs/Web/releases/tag/v0.9.9",
        assets: [
          { name: assetName, browser_download_url: "https://releases.local/asset", size: archiveBytes.byteLength },
          { name: "installer-manifest.json", browser_download_url: "https://releases.local/manifest", size: 128 },
        ],
      })
    }
    const mockFetch = ((input: string | URL | Request) => handler(input)) as typeof fetch

    try {
      // SEC-21 : un hôte non officiel est refusé fermement.
      await expect(
        applyMaiUpdate("0.9.9", "curl", {
          releasesUrl: "https://releases.local/release",
          fetcher: mockFetch,
          targetExecPath: installedBin,
          openBrowser: false,
        }),
      ).rejects.toThrow(/URL de releases refusée/)

      // SEC-20 : un manifeste sans signature détachée (.sig) est refusé sur loopback.
      await expect(
        applyMaiUpdate("0.9.9", "curl", {
          releasesUrl: "http://127.0.0.1:18787/release",
          fetcher: mockFetch,
          targetExecPath: installedBin,
          openBrowser: false,
        }),
      ).rejects.toThrow(/manifeste signé/)

      expect(fs.readFileSync(installedBin, "utf8")).toContain("0.9.7")
      expect(serveBadSha).toBe(false)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test("détecte npm, pnpm, bun, yarn, brew et construit le redémarrage post-mise à jour", () => {
    expect(detectInstallMethod("/usr/bin/bun", "/home/u/.bun/install/global/node_modules/@mdevs/cli/bin/mai", {})).toBe(
      "bun",
    )
    expect(detectInstallMethod("/usr/bin/node", "/home/u/.yarn/global/node_modules/@mdevs/cli/bin/mai", {})).toBe(
      "yarn",
    )
    expect(detectInstallMethod("/opt/homebrew/Cellar/maicli/1.0/bin/mai", "", {})).toBe("brew")
    expect(detectInstallMethod("/usr/bin/node", "/usr/lib/node_modules/@mdevs/cli/bin/mai", {})).toBe("npm")
    expect(detectInstallMethod("/usr/bin/node", "/usr/bin/mai", { MAI_INSTALL_METHOD: "pnpm" })).toBe("pnpm")
    expect(detectInstallMethod("/usr/bin/bun", "/repo/apps/code/packages/cli/src/index.ts", {})).toBeUndefined()

    const nativeRestart = buildCliRestartSpec({
      argv: ["--continue", "--model", "mai/opal"],
      execPath: "/home/u/.mai/bin/mai",
      method: "curl",
      sessionID: "ses_123",
    })
    expect(nativeRestart).toEqual({
      command: "/home/u/.mai/bin/mai",
      args: ["--session", "ses_123", "--model", "mai/opal"],
    })

    const npmRestart = buildCliRestartSpec({
      argv: ["--model", "mai/opal"],
      execPath: "/usr/bin/node",
      scriptPath: "/usr/lib/node_modules/@mdevs/cli/bin/mai.cjs",
      method: "npm",
    })
    expect(npmRestart).toEqual({
      command: "/usr/bin/node",
      args: ["/usr/lib/node_modules/@mdevs/cli/bin/mai.cjs", "--model", "mai/opal"],
    })

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-cleanup-bak-"))
    try {
      const bak = path.join(tmp, ".mai.bak-123")
      const exeOld = path.join(tmp, "mai.exe.old")
      const keep = path.join(tmp, "mai")
      fs.writeFileSync(bak, "old")
      fs.writeFileSync(exeOld, "old")
      fs.writeFileSync(keep, "current")
      cleanupStaleUpgradeBackups([tmp])
      expect(fs.existsSync(bak)).toBe(false)
      expect(fs.existsSync(exeOld)).toBe(false)
      expect(fs.existsSync(keep)).toBe(true)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
