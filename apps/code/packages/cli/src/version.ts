import { readFileSync } from "node:fs"
import path from "node:path"
import { Option, Schema } from "effect"

declare const MAI_CODE_VERSION: string
declare const MAI_CODE_CHANNEL: string
declare const MAI_CODE_ARTIFACT: string
declare const MAI_CODE_RELEASE_HIGHLIGHTS: string

function readCodePackageVersion(): string {
  const candidates = [
    path.resolve(import.meta.dirname, "../../../package.json"),
    path.resolve(import.meta.dirname, "../../../../package.json"),
    path.resolve(import.meta.dirname, "../package.json"),
  ]
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: unknown }
      if (typeof parsed.version === "string" && parsed.version.trim()) {
        return parsed.version.trim()
      }
    } catch {
      // Poursuit la recherche vers le manifeste suivant.
    }
  }
  return "0.0.0-dev"
}

const version = typeof MAI_CODE_VERSION === "string" ? MAI_CODE_VERSION : readCodePackageVersion()
const channel = typeof MAI_CODE_CHANNEL === "string" ? MAI_CODE_CHANNEL : "local"
const artifact = typeof MAI_CODE_ARTIFACT === "string" ? MAI_CODE_ARTIFACT : "cli"
// Stable release builds embed the release notes' Highlights; every other build has none.
const highlights =
  typeof MAI_CODE_RELEASE_HIGHLIGHTS === "string"
    ? Option.getOrElse(
        Schema.decodeUnknownOption(
          Schema.fromJsonString(Schema.Array(Schema.Struct({ title: Schema.String, body: Schema.String }))),
        )(MAI_CODE_RELEASE_HIGHLIGHTS),
        () => [],
      )
    : []

export {
  version as MAI_CODE_VERSION,
  channel as MAI_CODE_CHANNEL,
  artifact as MAI_CODE_ARTIFACT,
  highlights as MAI_CODE_HIGHLIGHTS,
}
export const MAI_CODE_LOCAL = channel === "local"
