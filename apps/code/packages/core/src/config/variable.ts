export * as ConfigVariable from "./variable.js"

import os from "os"
import path from "path"
import { Effect } from "effect"
import { type ParseError, parse } from "jsonc-parser"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import {
  type ConfigOrigin,
  PROJECT_SAFE_ENV_ALLOWLIST,
  canonicalizeWithLongestPrefix,
  estAutorise,
  isCanonicalPathWithin,
  isSensitiveConfigFileTarget,
} from "../security/workspace-trust.js"

type ParseSource =
  | {
      type: "path"
      path: string
    }
  | {
      type: "virtual"
      source: string
      dir: string
    }

type SubstituteInput = ParseSource & {
  text: string
  env?: Record<string, string | undefined>
  /** Collects the resolved path of every {file:path} the text reads. */
  references?: Set<string>
  /** Origine du document déterminée au chargement (SEC-01 / SEC-05). */
  origin?: ConfigOrigin
  /** Racine du dépôt pour confiner `{file:}` lorsque `host_read` est refusé. */
  workspaceDir?: string
  /** Répertoire home utilisateur pour bloquer les chemins sensibles. */
  homeDir?: string
}

const replaceEnv = (
  text: string,
  env: Record<string, string | undefined> | undefined,
  escape: boolean,
  options?: {
    readonly origin?: ConfigOrigin
    readonly source?: string
  },
) => {
  const origin = options?.origin
  const allowHostRead = origin === undefined ? false : estAutorise(origin, "host_read")
  return text.replace(/\{env:([^}]+)\}/g, (_, name: string) => {
    // SEC-05 : hors origine autorisée à lire l'hôte, seule une variable fournie
    // explicitement (ex. Manifeste d'intégration) ou dans l'allowlist non sensible
    // est substituée ; toute variable arbitraire de process.env est neutralisée.
    let value = ""
    if (env && Object.hasOwn(env, name)) {
      value = env[name] ?? ""
    } else if (allowHostRead) {
      value = process.env[name] ?? ""
    } else if (origin === "project_trusted" || origin === "project_untrusted") {
      if (PROJECT_SAFE_ENV_ALLOWLIST.has(name)) {
        value = process.env[name] ?? ""
      }
    }
    return escape ? JSON.stringify(value).slice(1, -1) : value
  })
}

/** Apply {env:VAR} substitutions to JSON/JSONC config text, escaping only when raw values break JSON. */
export function substituteEnv(
  text: string,
  env?: Record<string, string | undefined>,
  options?: { readonly origin?: ConfigOrigin; readonly source?: string },
): string {
  if (!text.includes("{env:")) return text
  const raw = replaceEnv(text, env, false, options)
  const errors: ParseError[] = []
  parse(raw, errors, { allowTrailingComma: true })
  if (!errors.length) return raw
  return replaceEnv(text, env, true, options)
}

/** Apply {env:VAR} and {file:path} substitutions to config text. */
export const substitute = Effect.fn("ConfigVariable.substitute")(function* (input: SubstituteInput) {
  const envOptions = { origin: input.origin, source: input.type === "path" ? input.path : input.source }
  if (!input.text.includes("{file:")) return substituteEnv(input.text, input.env, envOptions)
  // Build both env variants in one pass so substituted values cannot introduce new tokens.
  // Escape only when raw values break the JSON (e.g. Windows paths), so configs that parse today keep their meaning.
  const result = yield* substituteTokens(input)
  const errors: ParseError[] = []
  if (input.text.includes("{env:")) parse(result.raw, errors, { allowTrailingComma: true })
  if (!errors.length) return result.raw
  return result.escaped
})

const substituteTokens = Effect.fnUntraced(function* (input: SubstituteInput) {
  const fs = yield* FSUtil.Service
  const configDir = input.type === "path" ? path.dirname(input.path) : input.dir
  const configSource = input.type === "path" ? input.path : input.source
  const origin: ConfigOrigin = input.origin ?? "unknown"
  const allowHostRead = estAutorise(origin, "host_read")
  const envOptions = { origin: input.origin, source: configSource }
  const homeDir = input.homeDir ?? os.homedir()
  let raw = ""
  let escaped = ""
  let cursor = 0

  for (const match of input.text.matchAll(/\{file:((?:\{env:[^}]+\}|[^}])+)\}|\{env:([^}]+)\}/g)) {
    const token = match[0]
    const index = match.index
    const preceding = input.text.slice(cursor, index)
    raw += preceding
    escaped += preceding

    if (match[2] !== undefined) {
      const name = match[2]
      // SEC-05 : hors origine autorisée à lire l'hôte, seule une variable fournie
      // explicitement ou dans l'allowlist non sensible est substituée.
      let value = ""
      if (input.env && Object.hasOwn(input.env, name)) {
        value = input.env[name] ?? ""
      } else if (allowHostRead) {
        value = process.env[name] ?? ""
      } else if (origin === "project_trusted" || origin === "project_untrusted") {
        if (PROJECT_SAFE_ENV_ALLOWLIST.has(name)) {
          value = process.env[name] ?? ""
        }
      }
      raw += value
      escaped += JSON.stringify(value).slice(1, -1)
      cursor = index + token.length
      continue
    }

    const lineStart = input.text.lastIndexOf("\n", index - 1) + 1
    const prefix = input.text.slice(lineStart, index).trimStart()
    if (prefix.startsWith("//")) {
      raw += token
      escaped += token
      cursor = index + token.length
      continue
    }

    const filePath = replaceEnv(match[1], input.env, false, envOptions)
    if (!allowHostRead) {
      // SEC-05 : en configuration projet/non-confiance, `{file:}` est soit interdit
      // (env_content, unknown, integration), soit confiné strictement à un chemin
      // relatif réel à l'intérieur du dépôt et hors fichiers sensibles.
      const canReadRepoFile =
        (origin === "project_trusted" || origin === "project_untrusted") && Boolean(input.workspaceDir)
      if (!canReadRepoFile || !input.workspaceDir) {
        yield* Effect.logWarning("substitution {file:} bloquée par la politique de confiance", {
          source: configSource,
          origin,
          reference: token,
        })
        cursor = index + token.length
        continue
      }
      if (
        filePath.startsWith("~/") ||
        filePath === "~" ||
        path.isAbsolute(filePath) ||
        path.win32.isAbsolute(filePath)
      ) {
        yield* Effect.logWarning("substitution {file:} absolue ou ~/ refusée en configuration projet", {
          source: configSource,
          origin,
          reference: token,
        })
        cursor = index + token.length
        continue
      }
      const candidatePath = path.resolve(configDir, filePath)
      const canonicalCandidate = canonicalizeWithLongestPrefix(candidatePath)
      if (!isCanonicalPathWithin(input.workspaceDir, canonicalCandidate)) {
        yield* Effect.logWarning("substitution {file:} hors dépôt refusée en configuration projet", {
          source: configSource,
          origin,
          reference: token,
          path: canonicalCandidate,
        })
        cursor = index + token.length
        continue
      }
      if (isSensitiveConfigFileTarget(canonicalCandidate, homeDir)) {
        yield* Effect.logWarning("substitution {file:} vers un chemin sensible refusée", {
          source: configSource,
          origin,
          reference: token,
          path: canonicalCandidate,
        })
        cursor = index + token.length
        continue
      }
    }

    const expandedPath = FSUtil.expandHome(filePath, homeDir)
    const resolvedPath = allowHostRead
      ? path.resolve(configDir, expandedPath)
      : canonicalizeWithLongestPrefix(path.resolve(configDir, expandedPath))
    input.references?.add(resolvedPath)
    // Like a missing {env:VAR}, a missing or unreadable file substitutes empty so one stale secret
    // reference cannot take down every Location that loads this config.
    const fileContent = yield* fs.readFileString(resolvedPath).pipe(
      Effect.catch((cause) =>
        Effect.logWarning("config file reference is missing or unreadable", {
          source: configSource,
          reference: token,
          path: resolvedPath,
          cause,
        }).pipe(Effect.as("")),
      ),
    )

    const content = JSON.stringify(fileContent.trim()).slice(1, -1)
    raw += content
    escaped += content
    cursor = index + token.length
  }

  const remaining = input.text.slice(cursor)
  return { raw: raw + remaining, escaped: escaped + remaining }
})
