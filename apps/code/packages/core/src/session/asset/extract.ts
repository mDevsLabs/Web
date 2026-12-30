import { createHash } from "node:crypto"
import { or, sql, type SQL } from "drizzle-orm"
import type { SQLiteColumn } from "drizzle-orm/sqlite-core"
import { Option, Schema } from "effect"
import type { SessionAsset } from "@mdevs/mai-schema/session-asset"
import {
  ASSET_EXTENSIONS,
  assetMime,
  assetType,
  fileURLPath,
  mentionedAssets,
  networkPath,
  pathFlavor,
} from "@mdevs/mai-util/media"
import { EnvironmentPath } from "../../environment/path.js"
import type { SessionMessage } from "../message.js"
import type { SessionAssetTable } from "../sql.js"
import { SessionStored } from "../stored.js"

/** One asset a message shows, before its bytes or file are looked up. */
export interface Draft {
  readonly slot: string
  /** Where it is in its message, from its part's index and its own within the part, so it never moves. */
  readonly position: number
  readonly source: SessionAsset.Source
  readonly type: SessionAsset.Type
  readonly mime: string
  readonly name?: string
  readonly callID?: string
  /** The SHA-256 of its bytes, stored or inline. */
  readonly hash?: string
  readonly bytes?: number
  /** The paths it may be at, most likely first. */
  readonly candidates?: ReadonlyArray<string>
  /** How a reply named it, as written. */
  readonly text?: string
}

// A part holds fewer items than this.
const SLOTS = 1_000_000
const ordinal = (part: number, item: number) => part * SLOTS + item

export const GENERATORS = [
  "generate_image",
  "experimental_image_generate",
  "generate_video",
  "experimental_video_generate",
]

/** The assets a message shows, in order. Reads nothing: bytes, blobs and files are looked up afterwards. */
export function extract(message: SessionMessage.Info | SessionStored.User, directory: string, home?: string): Draft[] {
  const flavor = pathFlavor(directory)
  // A UNC path, a device path or a protocol-relative URL names another host, which a check would contact, whatever
  // named it: only the session's own folder may be on one. What is left with no path and no bytes shows nothing.
  const reachable = (file: string) => {
    if (!networkPath(file)) return true
    const relative = flavor.relative(directory, file)
    return networkPath(directory) && !relative.startsWith("..") && !flavor.isAbsolute(relative)
  }
  return draftsOf(message, directory, home).flatMap((draft): Draft[] => {
    if (!draft.candidates) return [draft]
    const candidates = draft.candidates.filter(reachable)
    if (candidates.length > 0) return [{ ...draft, candidates }]
    // Its bytes still show, and as it names no file there is nothing to check.
    return draft.hash ? [{ ...draft, candidates: undefined }] : []
  })
}

const nestedFile = Schema.is(
  Schema.Struct({
    tool: Schema.Literals(["read", "write"]),
    status: Schema.Literal("completed"),
    input: Schema.Struct({ path: Schema.String }),
  }),
)

function draftsOf(message: SessionMessage.Info | SessionStored.User, directory: string, home?: string): Draft[] {
  if (message.type === "user")
    return [
      ...(message.files ?? []).flatMap((file, index): Draft[] => {
        const type = assetType(file.mime, file.name)
        if (!type) return []
        const bytes = "uri" in file ? undefined : Buffer.from(file.data, "base64")
        // The file it was read from, while it is still there, gives it the file's key, as a reply naming it later has.
        const from = file.source.type === "uri" ? localFile(file.source.uri, directory) : undefined
        return [
          {
            slot: `file:${index}`,
            position: ordinal(0, index),
            source: "user",
            type,
            mime: file.mime,
            name: file.name,
            hash: "uri" in file ? SessionStored.refHash(file.uri) : sha256(bytes!),
            bytes: bytes?.length,
            ...(from ? { candidates: [from] } : {}),
          },
        ]
      }),
      ...attachments(message.metadata, directory),
    ]
  if (message.type === "synthetic") return generated(message.text, message.metadata)
  if (message.type !== "assistant") return []
  const flavor = pathFlavor(directory)
  // A machine-qualified path is never a relative path on this machine.
  const resolve = (name: string) => {
    if (EnvironmentPath.isHomePath(name, flavor)) return home ? flavor.join(home, name.slice(1)) : undefined
    if (EnvironmentPath.parse(name) || name.includes("://")) return undefined
    return flavor.resolve(directory, name)
  }
  const tools = message.content.flatMap((part, at): Draft[] => {
    // A failed call's output isn't something the session made.
    if (part.type !== "tool" || part.state.status !== "completed") return []
    const input = part.state.input
    const named = [input.path, input.filePath, input.file_path].find(
      (value): value is string => typeof value === "string",
    )
    const source: SessionAsset.Source = GENERATORS.includes(part.name) ? "generated" : "tool"
    const content = part.state.content ?? []
    // Code Mode flattens file results onto execute. Read preserves its input path in the file name, so join
    // by that name, never by the order parallel calls completed.
    const calls = part.name === "execute" ? part.state.metadata?.toolCalls : undefined
    const nested = Array.isArray(calls)
      ? calls.flatMap((call, index) => (nestedFile(call) ? [{ call, index }] : []))
      : []
    const reads = new Set(nested.flatMap(({ call }) => (call.tool === "read" ? [call.input.path] : [])))
    const direct = part.name === "read" && named ? resolve(named) : undefined
    const files = content.flatMap((item, index): Draft[] => {
      if (item.type !== "file") return []
      const type = assetType(item.mime, item.name)
      if (!type) return []
      const target = item.name && reads.has(item.name) ? resolve(item.name) : direct
      const common = {
        slot: `tool:${part.id}:${index}`,
        position: ordinal(at, index),
        source,
        type,
        mime: item.mime,
        name: item.name,
        callID: part.id,
      }
      // What `read` shows is a file: its appearances share the file's key, and it stays current.
      const read = target ? { candidates: [target] } : {}
      // Any tool may return a URI, so a malformed `media:` one falls through to name nothing.
      if (Schema.is(SessionStored.Ref)(item.uri)) return [{ ...common, ...read, hash: SessionStored.refHash(item.uri) }]
      const data = /^data:[^,]*;base64,(.+)$/s.exec(item.uri)?.[1]
      if (data) {
        const bytes = Buffer.from(data, "base64")
        return [{ ...common, ...read, hash: sha256(bytes), bytes: bytes.length }]
      }
      const file = localFile(item.uri, directory)
      return file ? [{ ...common, candidates: [file] }] : []
    })
    // A document read as text has no file item; the completed call is its only record.
    const pathDraft = (tool: "read" | "write", path: string, index?: number): Draft[] => {
      const mime = assetMime(path, flavor)
      if (!mime) return []
      const type = assetType(mime)
      if (!type || (tool === "read" && type !== "document")) return []
      const target = resolve(path)
      if (!target) return []
      const slot = `${tool === "read" ? "read" : "written"}:${part.id}`
      return [
        {
          slot: index === undefined ? slot : `${slot}:${index}`,
          position: ordinal(at, content.length + (index ?? 0)),
          source: tool === "read" ? "tool" : "written",
          type,
          mime,
          callID: part.id,
          candidates: [target],
        },
      ]
    }
    if (part.name === "execute") {
      const returned = new Set(files.map((file) => file.name))
      return [
        ...files,
        ...nested.flatMap(({ call, index }) => {
          if (call.tool === "read" && returned.has(call.input.path)) return []
          return pathDraft(call.tool, call.input.path, index)
        }),
      ]
    }
    if (named && part.name === "write") return [...files, ...pathDraft("write", named)]
    if (named && part.name === "read" && !files.length) return pathDraft("read", named)
    return files
  })
  // A reply is read once it is finished, not while it streams.
  if (message.time.completed === undefined) return tools
  const texts = message.content.flatMap((part, at) => (part.type === "text" ? [{ text: part.text, at }] : []))
  const replies = mentionedAssets(
    texts.map((part) => part.text),
    directory,
    home,
  ).flatMap((mentions, part) =>
    mentions.map(
      (mention, index): Draft => ({
        slot: `text:${part}:${index}`,
        position: ordinal(texts[part]!.at, index),
        source: "reply",
        type: assetType(mention.mime)!,
        mime: mention.mime,
        candidates: mention.candidates,
        text: mention.text,
      }),
    ),
  )
  return [...tools, ...replies]
}

// Desktop sends a file the model can't take inline, as a video or one over 20 MB, as a path on the server, listed in
// the message's metadata. A malformed entry is skipped rather than the rest.
const decodeAttachments = Schema.decodeUnknownOption(Schema.Struct({ attachments: Schema.Array(Schema.Unknown) }))
const decodeAttachment = Schema.decodeUnknownOption(
  Schema.Struct({ name: Schema.String, mime: Schema.String, path: Schema.String }),
)

function attachments(metadata: unknown, directory: string): Draft[] {
  const listed = Option.getOrUndefined(decodeAttachments(metadata))?.attachments ?? []
  return listed.flatMap((entry, index): Draft[] => {
    const attachment = Option.getOrUndefined(decodeAttachment(entry))
    if (!attachment) return []
    // Desktop normalizes text-like path attachments to text/plain, including RTF and SVG.
    const named = attachment.mime === "text/plain" ? assetMime(attachment.name) : undefined
    const mime = named === "application/rtf" || named === "image/svg+xml" ? named : attachment.mime
    const type = assetType(mime, attachment.name)
    if (!type) return []
    return [
      {
        slot: `attachment:${index}`,
        position: ordinal(1, index),
        source: "user",
        type,
        mime,
        name: attachment.name,
        candidates: [pathFlavor(directory).resolve(directory, attachment.path)],
      },
    ]
  })
}

// A notice names the saved files, server paths: `Saved image: <path> (<model>).`, `Saved 2 images: <path>, <path>
// (<model>).`, `Saved 1 of 2 images: <path> (<model>); stopped at …`, `Saved video: <path>.` or `Saved 2 videos: <path>,
// <path>.`
function generated(text: string, metadata: Readonly<Record<string, unknown>> | undefined): Draft[] {
  if (!GENERATORS.includes(String(metadata?.source)) || metadata?.state !== "completed") return []
  const images = /Saved (?:image|\d+(?: of \d+)? images): (.+?) \([^()\r\n]+\)(?:\.$|; stopped at )/m
    .exec(text)?.[1]
    ?.split(", ")
  const videos = /Saved (?:video|\d+ videos): (.+)\.$/m.exec(text)?.[1]?.split(", ")
  return (images ?? videos ?? [])
    .filter((file) => /^(?:\/|[a-z]:[\\/])/i.test(file))
    .flatMap((file, index): Draft[] => {
      // Only media is generated: a name with another extension is taken for what the notice says it saved.
      const named = assetMime(file, pathFlavor(file))
      const mime = named && assetType(named) !== "document" ? named : images ? "image/png" : "video/mp4"
      return [
        {
          slot: `generated:${index}`,
          position: ordinal(0, index),
          source: "generated",
          type: assetType(mime)!,
          mime,
          candidates: [file],
        },
      ]
    })
}

// A `file:` URL's path in the server's own flavor, so it keys the same file as a path written out does.
function localFile(uri: string, directory: string) {
  const file = /^file:/i.test(uri) ? fileURLPath(uri) : undefined
  return file === undefined ? undefined : pathFlavor(directory).resolve(directory, file)
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

export const fileContent = (data: SQLiteColumn) => sql`instr(${data}, '"type":"file"')`
// Direct calls use name; Code Mode keeps nested calls in metadata.toolCalls with a tool field.
export const writeCall = (data: SQLiteColumn) =>
  sql`(instr(${data}, '"name":"write"') or instr(${data}, '"tool":"write"'))`
export const readCall = (data: SQLiteColumn) =>
  sql`(instr(${data}, '"name":"read"') or instr(${data}, '"tool":"read"'))`
// LIKE folds ASCII case, as `.PNG` counts too. The extensions are constants written into the statement, so it binds
// none of them.
export const namesMedia = (data: SQLiteColumn): SQL =>
  or(...Object.keys(ASSET_EXTENSIONS).map((extension) => sql`${data} like ${sql.raw(`'%${extension}%'`)}`))!

export function toInfo(row: typeof SessionAssetTable.$inferSelect): SessionAsset.Info {
  return {
    id: row.id,
    sessionID: row.session_id,
    messageID: row.message_id,
    callID: row.call_id ?? undefined,
    source: row.source,
    type: row.type,
    mime: row.mime,
    name: row.name ?? undefined,
    key: row.key,
    blobID: row.blob_id ?? undefined,
    path: row.path ?? undefined,
    environmentID: row.environment_id ?? undefined,
    bytes: row.bytes ?? undefined,
    size: row.width !== null && row.height !== null ? { width: row.width, height: row.height } : undefined,
    durationMs: row.duration_ms ?? undefined,
    text: row.text ?? undefined,
    time: { created: row.time_created, updated: row.time_updated },
  }
}
