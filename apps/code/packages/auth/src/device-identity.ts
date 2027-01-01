import { createHash, generateKeyPairSync, sign } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { resolveMaiDataDir } from "./cache.js"

/**
 * Identité cryptographique locale d'un appareil CLI (SEC-2 / CLI-D5).
 *
 * Génère une paire Ed25519 sur l'appareil, stocke la clé privée en mode 0600
 * dans `~/.local/share/mai/device-key.json` et ne l'exporte jamais.
 */

export interface LocalDeviceKeyPair {
  readonly publicKeyPem: string
  readonly privateKeyPem: string
  readonly fingerprint: string
  readonly createdAt: string
}

export interface LocalDeviceIdentityPublic {
  readonly fingerprint: string
  readonly publicKeyPem: string
  readonly createdAt: string
  readonly hostname: string
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly cpuCount: number
  readonly totalRamMb: number
}

export function resolveDeviceKeyFilePath(env: Record<string, string | undefined> = process.env): string {
  if (env.MAI_DEVICE_KEY_FILE?.trim()) {
    return path.resolve(env.MAI_DEVICE_KEY_FILE.trim())
  }
  return path.join(resolveMaiDataDir(env), "device-key.json")
}

export function computeDeviceFingerprint(publicKeyPem: string): string {
  return createHash("sha256").update(publicKeyPem.trim(), "utf8").digest("hex")
}

export function loadOrCreateDeviceKeyPair(env: Record<string, string | undefined> = process.env): LocalDeviceKeyPair {
  const filePath = resolveDeviceKeyFilePath(env)
  try {
    if (fs.existsSync(filePath)) {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<LocalDeviceKeyPair>
      if (
        typeof raw.publicKeyPem === "string" &&
        typeof raw.privateKeyPem === "string" &&
        raw.publicKeyPem.includes("PUBLIC KEY") &&
        raw.privateKeyPem.includes("PRIVATE KEY")
      ) {
        return {
          createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
          fingerprint: computeDeviceFingerprint(raw.publicKeyPem),
          privateKeyPem: raw.privateKeyPem,
          publicKeyPem: raw.publicKeyPem,
        }
      }
    }
  } catch {
    // Fichier absent ou corrompu : régénération sécurisée.
  }

  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString()
  const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString()
  const fingerprint = computeDeviceFingerprint(publicKeyPem)
  const record: LocalDeviceKeyPair = {
    createdAt: new Date().toISOString(),
    fingerprint,
    privateKeyPem,
    publicKeyPem,
  }

  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { mode: 0o700, recursive: true })
  const tmpPath = `${filePath}.tmp-${process.pid}`
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { encoding: "utf8", mode: 0o600 })
  try {
    fs.chmodSync(tmpPath, 0o600)
  } catch {
    // chmod non supporté sur certains FS Windows
  }
  fs.renameSync(tmpPath, filePath)
  return record
}

export function getLocalDevicePublicIdentity(
  env: Record<string, string | undefined> = process.env,
): LocalDeviceIdentityPublic {
  const pair = loadOrCreateDeviceKeyPair(env)
  return {
    arch: process.arch,
    cpuCount: Math.max(1, os.cpus().length),
    createdAt: pair.createdAt,
    fingerprint: pair.fingerprint,
    hostname: os.hostname() || "appareil-mai",
    platform: process.platform,
    publicKeyPem: pair.publicKeyPem,
    totalRamMb: Math.max(512, Math.round(os.totalmem() / (1024 * 1024))),
  }
}

export function signDevicePayload(
  payload: string,
  env: Record<string, string | undefined> = process.env,
): { fingerprint: string; signatureBase64: string } {
  const pair = loadOrCreateDeviceKeyPair(env)
  const signature = sign(null, Buffer.from(payload, "utf8"), pair.privateKeyPem)
  return {
    fingerprint: pair.fingerprint,
    signatureBase64: signature.toString("base64"),
  }
}
