import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import {
  applyMaiUpdate,
  detectInstallMethod,
  resolveCliAssetName,
  verifyArchiveIntegrity,
} from "../src/services/updater"
import { renderHelp } from "./fixture/help"

describe("commande upgrade / update", () => {
  test("appears in help and queries mDevsLabs/Web releases without contacting upstream", async () => {
    const [root, help] = await Promise.all([renderHelp(["--help"]), renderHelp(["upgrade", "--help"])])
    expect(root.exitCode).toBe(0)
    expect(root.stdout).toContain("upgrade")
    expect(help.exitCode).toBe(0)

    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        return Response.json({
          tag_name: "v0.9.8",
          html_url: "https://github.com/mDevsLabs/Web/releases/tag/v0.9.8",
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
      expect(stdout).toContain("0.9.8")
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
    const tar = spawnSync("tar", ["-czf", archivePath, "-C", pkgSrcDir, binName], { encoding: "utf8" })
    expect(tar.status).toBe(0)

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
      serveBadSha = true
      await expect(
        applyMaiUpdate("0.9.9", "curl", {
          releasesUrl: "https://releases.local/release",
          fetcher: mockFetch,
          targetExecPath: installedBin,
          openBrowser: false,
        }),
      ).rejects.toThrow(/SHA-256/)
      expect(fs.readFileSync(installedBin, "utf8")).toContain("0.9.7")

      serveBadSha = false
      await applyMaiUpdate("0.9.9", "curl", {
        releasesUrl: "https://releases.local/release",
        fetcher: mockFetch,
        targetExecPath: installedBin,
        openBrowser: false,
      })
      expect(fs.readFileSync(installedBin, "utf8")).toContain("0.9.9")
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
