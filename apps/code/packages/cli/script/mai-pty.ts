import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"

export type MaiCodePtyAsset = {
  readonly source: string
  readonly version: string
  readonly sha256: string
}

type Target = {
  readonly platform: string
  readonly arch: string
  readonly libc?: "glibc" | "musl"
}

const core = createRequire(path.resolve(import.meta.dirname, "../../core/package.json"))
const pty = createRequire(core.resolve("@opencode/pty/package.json"))

export async function resolveMaiCodePty(target: Target): Promise<MaiCodePtyAsset | undefined> {
  if (target.platform !== "darwin" && target.platform !== "linux" && target.platform !== "win32") return undefined
  if (target.arch !== "arm64" && target.arch !== "x64") return undefined

  const suffix = [target.platform, target.arch, target.platform === "linux" ? (target.libc ?? "glibc") : undefined]
    .filter(Boolean)
    .map((value) => (value === "glibc" ? "gnu" : value))
    .join("-")
  const name = `@opencode/pty-${suffix}`
  const local = process.env.MAI_CODE_PTY_BIN
  if (local && (target.platform !== process.platform || target.arch !== process.arch))
    throw new Error("MAI_CODE_PTY_BIN can only be embedded in a build for the current platform and architecture")
  const signedRoot = process.env.MAI_CODE_SIGNED_HELPERS_DIR
  const signed =
    !local && signedRoot && target.platform === "win32"
      ? path.resolve(signedRoot, "mai-pty", `win32-${target.arch}`, "mai-pty.exe")
      : undefined
  if (signed && !(await Bun.file(signed).exists())) {
    throw new Error(`Missing signed mai-pty helper for win32-${target.arch}: ${signed}`)
  }
  const source = local
    ? path.resolve(local)
    : (signed ?? pty.resolve(`${name}/bin/${target.platform === "win32" ? "opencode-pty.exe" : "opencode-pty"}`))
  const manifest: unknown = local
    ? { version: "local" }
    : JSON.parse(await readFile(pty.resolve(`${name}/package.json`), "utf8"))
  if (!manifest || typeof manifest !== "object" || !("version" in manifest) || typeof manifest.version !== "string")
    throw new Error(`Invalid package metadata for ${name}`)

  return {
    source,
    version: manifest.version,
    sha256: createHash("sha256")
      .update(await readFile(source))
      .digest("hex"),
  }
}
