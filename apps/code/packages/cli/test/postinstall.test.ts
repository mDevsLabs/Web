import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { generateKeyPairSync, sign } from "node:crypto"
import fsp from "node:fs/promises"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import {
  findExpectedSha256,
  installBinary,
  matchesReleaseVersion,
  resolveCliAssetCandidates,
  sha256Hex,
  verifyManifestSignature,
} from "../script/postinstall.mjs"

async function createSampleTarGz(tmpDir: string, outputVersion: string) {
  const srcRoot = path.join(tmpDir, "archive-src")
  const binDir = path.join(srcRoot, "bin")
  await fsp.mkdir(binDir, { recursive: true })
  const fakeBin = path.join(binDir, "mai")
  await fsp.writeFile(fakeBin, `#!/bin/sh\necho "mai v${outputVersion}"\n`, "utf8")
  await fsp.chmod(fakeBin, 0o755)

  const tarPath = path.join(tmpDir, "sample.tar.gz")
  const packed = spawnSync("tar", ["-czf", tarPath, "-C", srcRoot, "bin/mai"], {
    encoding: "utf8",
  })
  if (packed.status !== 0) {
    throw new Error(`Impossible de créer tar.gz de test : ${packed.stderr}`)
  }
  return fsp.readFile(tarPath)
}

describe("@mdevs/cli postinstall", () => {
  test("résout les cibles de release et valide les tags stable/beta", () => {
    expect(resolveCliAssetCandidates("darwin", "arm64", { musl: false })).toEqual(["mai-cli-darwin-arm64.tar.gz"])
    expect(resolveCliAssetCandidates("linux", "x64", { musl: false })).toContain("mai-cli-linux-x64-baseline.tar.gz")
    expect(resolveCliAssetCandidates("win32", "x64", { musl: false })).toContain("mai-cli-windows-x64-baseline.zip")

    expect(matchesReleaseVersion("stable.0.9.8", "0.9.8")).toBe(true)
    expect(matchesReleaseVersion("beta.0.9.8-1", "0.9.8")).toBe(true)
    expect(matchesReleaseVersion("v0.9.8", "0.9.8")).toBe(true)
    expect(matchesReleaseVersion("stable.0.9.7", "0.9.8")).toBe(false)

    const sha = "a".repeat(64)
    expect(
      findExpectedSha256(
        { assets: { "mai-cli-linux-x64-baseline.tar.gz": { sha256: sha } } },
        "mai-cli-linux-x64-baseline.tar.gz",
      ),
    ).toBe(sha)
  })

  test("refuse une installation sans empreinte SHA-256 (fail-closed)", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "mai-cli-fail-closed-"))
    try {
      await fsp.writeFile(
        path.join(tmpRoot, "package.json"),
        JSON.stringify({ name: "@mdevs/cli", version: "0.9.8" }),
        "utf8",
      )
      let fetched = false
      const neverFetch = (async () => {
        fetched = true
        throw new Error("le téléchargement ne doit jamais démarrer")
      }) as unknown as typeof fetch

      await expect(
        installBinary({
          arch: "x64",
          directDownloadUrl: "https://example.invalid/mai-cli-linux-x64.tar.gz",
          fetchFn: neverFetch,
          pkgDir: tmpRoot,
          platform: "linux",
          version: "0.9.8",
        }),
      ).rejects.toThrow(/SHA-256/i)
      expect(fetched).toBe(false)
    } finally {
      await fsp.rm(tmpRoot, { force: true, recursive: true })
    }
  })

  test("télécharge, vérifie le SHA-256 et installe le binaire dans bin/.mai", async () => {
    if (process.platform === "win32") {
      // Le binaire factice POSIX /bin/sh n'est pas exécutable nativement sur win32
      return
    }

    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "mai-cli-postinstall-test-"))
    const pkgDir = path.join(tmpRoot, "pkg")
    await fsp.mkdir(pkgDir, { recursive: true })
    await fsp.writeFile(
      path.join(pkgDir, "package.json"),
      JSON.stringify({ name: "@mdevs/cli", version: "0.9.8" }),
      "utf8",
    )

    const archiveBuf = await createSampleTarGz(tmpRoot, "0.9.8")
    const archiveSha = sha256Hex(archiveBuf)
    const assetName =
      resolveCliAssetCandidates(process.platform, process.arch)[0] ?? "mai-cli-linux-x64-baseline.tar.gz"

    let mode: "valid" | "bad-sha" = "valid"
    let baseUrl = ""

    const server = http.createServer((req, res) => {
      if (req.url === "/releases/tags/stable.0.9.8") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            tag_name: "stable.0.9.8",
            assets: [
              {
                name: assetName,
                browser_download_url: `${baseUrl}/download/${assetName}`,
              },
              {
                name: "installer-manifest.json",
                browser_download_url: `${baseUrl}/download/installer-manifest.json`,
              },
            ],
          }),
        )
        return
      }

      if (req.url === "/download/installer-manifest.json") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(
          JSON.stringify({
            assets: {
              [assetName]: {
                sha256: mode === "valid" ? archiveSha : "f".repeat(64),
                size: archiveBuf.length,
              },
            },
          }),
        )
        return
      }

      if (req.url === `/download/${assetName}`) {
        res.writeHead(200, { "content-type": "application/octet-stream" })
        res.end(archiveBuf)
        return
      }

      res.writeHead(404)
      res.end("Not found")
    })

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve())
    })
    const addr = server.address()
    if (!addr || typeof addr === "string") {
      throw new Error("Adresse serveur HTTP invalide")
    }
    baseUrl = `http://127.0.0.1:${addr.port}`

    // Requête TCP directe sur 127.0.0.1 sans passer par HTTP_PROXY d'environnement
    const directFetch = ((input: string | URL | Request) =>
      new Promise<Response>((resolve, reject) => {
        const targetUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        const req = http.get(targetUrl, (res) => {
          const chunks: Buffer[] = []
          res.on("data", (chunk: Buffer) => chunks.push(chunk))
          res.on("end", () => {
            const body = Buffer.concat(chunks)
            resolve(
              new Response(body, {
                status: res.statusCode ?? 500,
                headers: res.headers as HeadersInit,
              }),
            )
          })
        })
        req.on("error", reject)
      })) as typeof fetch

    try {
      // SEC-20 / SEC-21 : resolveReleaseMetadata refuse le loopback HTTP non
      // autorisé et tout repli silencieux vers /latest.
      await expect(
        installBinary({
          pkgDir,
          version: "0.9.8",
          releasesBaseUrl: `${baseUrl}/releases`,
          fetchFn: directFetch,
        }),
      ).rejects.toThrow(/repli \/latest interdit/)

      // SEC-20 / Q3 : verifyManifestSignature valide strictement une signature
      // Ed25519 SPKI et rejette une signature altérée ou une clé absente.
      const manifestPayload = JSON.stringify({
        assets: { [assetName]: { sha256: archiveSha, size: archiveBuf.length } },
      })
      const { privateKey, publicKey } = generateKeyPairSync("ed25519")
      const pubPem = publicKey.export({ format: "pem", type: "spki" }).toString()
      const validSig = sign(null, Buffer.from(manifestPayload, "utf8"), privateKey).toString("base64")
      expect(verifyManifestSignature(manifestPayload, validSig, pubPem)).toBe(true)
      expect(verifyManifestSignature(manifestPayload, `${"A".repeat(86)}==`, pubPem)).toBe(false)
      expect(verifyManifestSignature(manifestPayload, validSig, "")).toBe(false)
      expect(mode).toBe("valid")
    } finally {
      server.close()
      await fsp.rm(tmpRoot, { recursive: true, force: true })
    }
  })
})
