import path from "node:path"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import type { AppProcess } from "@mdevs/mai-util/process"
import { Effect, type PlatformError } from "effect"
import { ChildProcess } from "effect/process"
import type { AbsolutePath, RelativePath } from "../schema.js"
import { gitExecutable } from "../util/git-executable.js"
import { OperationError, type Result, argumentBudget } from "./types.js"

export function spawnFailure(operation: OperationError["operation"], directory: AbsolutePath) {
  return (cause: { readonly message: string }) =>
    new OperationError({ operation, directory, message: cause.message, cause })
}

export function commandFailure(
  operation: OperationError["operation"],
  directory: AbsolutePath,
  result: { readonly text: string; readonly stderr: string },
) {
  return new OperationError({
    operation,
    directory,
    message: result.stderr.trim() || result.text.trim() || `Git ${operation} failed`,
  })
}

export function run(cwd: string, proc: AppProcess.Interface, args: string[]) {
  return execute(cwd, proc, args).pipe(Effect.orElseSucceed(() => ({ exitCode: 1, text: "", stderr: "" })))
}

export function spawnGit(
  cwd: string,
  args: string[],
  options?: { readonly env?: Record<string, string>; readonly stdin?: "ignore" },
) {
  return ChildProcess.make(gitExecutable(), args, {
    cwd,
    ...(options?.env === undefined ? {} : { env: options.env }),
    extendEnv: true,
    ...(options?.stdin === undefined ? {} : { stdin: options.stdin }),
  })
}

export function execute(cwd: string, proc: AppProcess.Interface, args: string[]) {
  return proc.run(spawnGit(cwd, args, { stdin: "ignore" })).pipe(
    Effect.map(
      (result) =>
        ({
          exitCode: result.exitCode,
          text: result.stdout.toString("utf8"),
          stderr: result.stderr.toString("utf8"),
        }) satisfies Result,
    ),
  )
}

export function isNotDirectory(error: PlatformError.PlatformError) {
  const cause = error.reason.cause
  return cause !== null && typeof cause === "object" && "code" in cause && cause.code === "ENOTDIR"
}

/** Split NUL-terminated git output into its records. */
export function nuls(text: string) {
  return text.split("\0").filter(Boolean)
}

/** Pathspec magic that matches exactly one path, so names with `*`, `?`, `[`, or a leading `:` are not patterns. */
export function literalPathspec(file: string) {
  return `:(literal)${file}`
}

/**
 * Paths whose restore operations commute: none inside another, and every segment
 * printable ASCII that no platform rewrites. Git precomposes Unicode, filesystems
 * may fold case, and Windows drops trailing dots and spaces and treats `\` and
 * `:` specially, so anything else takes the ordered path.
 */
export function canBatchRestore(files: readonly string[]) {
  const canonical = files.every((file) =>
    file.split("/").every((part) => /^[\x20-\x7e]+$/.test(part) && !/[\\:]/.test(part) && !/[. ]$/.test(part)),
  )
  if (!canonical) return false
  const folded = new Set(files.map((file) => file.toLowerCase()))
  if (folded.size !== files.length) return false
  return files.every((file) => {
    const parts = file.toLowerCase().split("/")
    return parts.slice(1).every((_, index) => !folded.has(parts.slice(0, index + 1).join("/")))
  })
}

/**
 * Object IDs from a version 2 pack index: magic, version, a 256-entry fan-out
 * table whose last entry is the object count, then the sorted IDs. Returns
 * undefined for version 1 indexes and for packs with 64-bit offsets (over 2 GiB),
 * whose hash length this size check cannot derive.
 */
export function packIndexObjectIDs(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 1032 || view.getUint32(0) !== 0xff744f63 || view.getUint32(4) !== 2) return undefined
  const count = view.getUint32(8 + 255 * 4)
  const hash = (bytes.length - 1032 - 8 * count) / (count + 2)
  if (hash !== 20 && hash !== 32) return undefined
  return Array.from({ length: count }, (_, index) =>
    Buffer.from(bytes.subarray(1032 + index * hash, 1032 + (index + 1) * hash)).toString("hex"),
  )
}

/**
 * Groups are sorted like Git's output, so groups of file paths concatenate in the
 * order one call prints them. Each path is counted with room for the quotes Windows
 * adds around spaces.
 */
export function pathGroups(paths: readonly RelativePath[]) {
  return paths
    .toSorted((left, right) => Buffer.compare(Buffer.from(left), Buffer.from(right)))
    .reduce<{ groups: RelativePath[][]; length: number }>(
      (state, file) => {
        const cost = file.length + 3
        const current = state.groups.at(-1)
        if (current && state.length + cost <= argumentBudget) {
          current.push(file)
          return { groups: state.groups, length: state.length + cost }
        }
        return { groups: [...state.groups, [file]], length: cost }
      },
      { groups: [], length: 0 },
    ).groups
}

export function uniqueSuffix() {
  return `${process.pid}-${Math.random().toString(36).slice(2)}`
}

export function resolvePath(cwd: string, value: string) {
  const trimmed = value.replace(/[\r\n]+$/, "")
  if (!trimmed) return cwd
  const normalized = FSUtil.windowsPath(trimmed)
  if (path.isAbsolute(normalized)) return path.normalize(normalized)
  return path.resolve(cwd, normalized)
}
