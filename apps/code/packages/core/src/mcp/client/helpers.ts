import {
  OAuthError,
  OAuthErrorCode,
  SdkError,
  SdkErrorCode,
  SdkHttpError,
  type VersionNegotiationOptions,
} from "@modelcontextprotocol/client"
import { Option, PlatformError, Schema } from "effect"
import type { ConfigMCP } from "@mdevs/mai-schema/config/mcp"
import { isRecord } from "@mdevs/mai-util/record"
import { codecFor } from "../../tool/runtime.js"
import type { CallToolContent, CallToolResult, SdkCallToolResult } from "./types.js"

export const toError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)))

// Fetch reports network failures as a TypeError carrying a system error code: Bun sets it on the TypeError
// itself, Node's undici on its cause ("fetch failed" with cause ENOTFOUND, UND_ERR_CONNECT_TIMEOUT, ...).
const networkCode = (error: TypeError) => {
  const source = "code" in error ? error : error.cause
  return source instanceof Object && "code" in source && typeof source.code === "string" ? source.code : undefined
}

// HTTP statuses and network error codes live on error properties and are lost once flattened to a message.
export const describe = (error: unknown) => {
  if (!(error instanceof Error)) return String(error)
  const detail =
    error instanceof SdkHttpError
      ? `HTTP ${error.status}`
      : error instanceof TypeError
        ? networkCode(error)
        : !(error instanceof SdkError) && "code" in error && typeof error.code === "string"
          ? error.code
          : undefined
  return detail && !error.message.includes(detail) ? `${error.message} (${detail})` : error.message
}

// Overloaded or restarting servers and dropped connections usually recover within a second.
// 501 means the server will never support the request.
export const isTransient = (error: unknown) =>
  error instanceof SdkHttpError
    ? error.status === 408 || error.status === 429 || (error.status >= 500 && error.status !== 501)
    : error instanceof TypeError && ("code" in error || networkCode(error) !== undefined)

// JSON object members and schema required arrays are unordered, but literal values and other arrays retain order.
const LITERAL_KEYS = new Set(["const", "default", "example", "examples", "enum"])
export const canonicalize = (value: unknown, inLiteral = false): unknown => {
  if (Array.isArray(value)) return value.map((entry) => canonicalize(entry, inLiteral))
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [
        key,
        !inLiteral && key === "required" && Array.isArray(entry) && entry.every((item) => typeof item === "string")
          ? [...entry].sort()
          : canonicalize(entry, inLiteral || LITERAL_KEYS.has(key)),
      ]),
  )
}

// MCP Apps: a view is one of its server's resources, so a server that offers none can't show one, as when a gateway
// passes a server's tools through without its resources. Its tools answer as plain tools; who may call them stays.
export const withoutView = (meta: Record<string, unknown>) => {
  const { "ui/resourceUri": _legacy, ...rest } = meta
  if (!isRecord(rest.ui)) return rest
  const { resourceUri: _uri, ...ui } = rest.ui
  return { ...rest, ui }
}

export const decodeMethodNotFound = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ error: Schema.Struct({ code: Schema.Literal(-32601) }) })),
)

// A failed auto probe wraps the error it hit.
export function negotiated(error: unknown): unknown {
  if (error instanceof SdkError && error.code === SdkErrorCode.EraNegotiationFailed && error.cause !== undefined)
    return negotiated(error.cause)
  return error
}

// The server isn't there: a local command or working directory that doesn't exist, or a URL that answers 404 or 410.
export function missing(error: unknown): boolean {
  return (
    (PlatformError.isPlatformError(error) && error.reason._tag === "NotFound") ||
    (error instanceof SdkHttpError && (error.status === 404 || error.status === 410))
  )
}

// Connecting again would fail the same way: the server could not be spawned or reached, did not answer in
// time, is overloaded or down for now, or refused this client's access.
export function repeats(error: unknown): boolean {
  return (
    (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout) ||
    // Refused credentials, even without OAuth: any connection with them would be refused the same way.
    (error instanceof SdkHttpError && (error.status === 401 || error.status === 403)) ||
    // The authorization server could not refresh the token for now; see McpOAuth.
    (error instanceof OAuthError && error.code === OAuthErrorCode.TemporarilyUnavailable) ||
    isTransient(error) ||
    PlatformError.isPlatformError(error)
  )
}

// Legacy sends the plain initialize handshake with no discover probe.
export function negotiation(protocol: ConfigMCP.Protocol, timeoutMs: number): VersionNegotiationOptions | undefined {
  if (protocol === "legacy") return undefined
  // Fail fast on servers that never answer the probe; stdio then falls back in place, HTTP through `negotiate`.
  if (protocol === "auto") return { mode: "auto", probe: { timeoutMs } }
  return { mode: { pin: protocol } }
}

export function toCallToolResult(result: SdkCallToolResult): CallToolResult {
  return {
    isError: result.isError === true,
    structured: result.structuredContent,
    ...(isRecord(result._meta) ? { meta: result._meta } : {}),
    blocks: result.content,
    content: result.content.flatMap((part): CallToolContent[] => {
      if (part.type === "text") return [{ type: "text", text: part.text }]
      if (part.type === "image" || part.type === "audio")
        return [{ type: "media", data: part.data, mimeType: part.mimeType }]
      if (part.type === "resource_link") return [{ type: "text", text: part.uri }]
      if (part.type === "resource") {
        const resource = part.resource
        if ("text" in resource) return [{ type: "text", text: resource.text }]
        if ("blob" in resource && resource.mimeType !== undefined)
          return [{ type: "media", data: resource.blob, mimeType: resource.mimeType, uri: resource.uri }]
        return [{ type: "text", text: resource.uri }]
      }
      return []
    }),
  }
}

// SEP-2243 `x-mcp-header` mirroring, which the SDK applies to tool calls but does not export for other requests.
export type HeaderParam = { readonly path: ReadonlyArray<string>; readonly header: string }
const HEADER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const HEADER_TYPES = new Set(["string", "integer", "boolean"])
// Subschemas a properties-only chain never passes through; an annotation under one invalidates the schema.
const UNREACHABLE = new Set([
  "items",
  "prefixItems",
  "contains",
  "additionalProperties",
  "unevaluatedProperties",
  "unevaluatedItems",
  "propertyNames",
  "patternProperties",
  "dependentSchemas",
  "oneOf",
  "anyOf",
  "allOf",
  "not",
  "if",
  "then",
  "else",
  "$defs",
  "definitions",
])

/** The annotated arguments of an input schema, or why its annotations are invalid. */
export function headerParams(schema: unknown): HeaderParam[] | string {
  const params: HeaderParam[] = []
  const seen = new Set<string>()
  const visit = (node: unknown, path: string[], reachable: boolean): string | undefined => {
    if (Array.isArray(node)) return node.map((child) => visit(child, path, false)).find(Boolean)
    if (!isRecord(node)) return undefined
    const header = node["x-mcp-header"]
    if (header !== undefined) {
      const at = path.join(".") || "<root>"
      if (!reachable || path.length === 0)
        return `${at}: x-mcp-header is only allowed on a property reached through properties`
      if (typeof header !== "string" || !HEADER_TOKEN.test(header))
        return `${at}: x-mcp-header is not a valid header name`
      if (typeof node.type !== "string" || !HEADER_TYPES.has(node.type))
        return `${at}: x-mcp-header needs a string, integer or boolean type`
      if (seen.has(header.toLowerCase())) return `${at}: x-mcp-header ${header} is declared twice`
      seen.add(header.toLowerCase())
      params.push({ path, header })
    }
    if (isRecord(node.properties))
      for (const [key, child] of Object.entries(node.properties)) {
        const fault = visit(child, [...path, key], reachable)
        if (fault) return fault
      }
    for (const [key, child] of Object.entries(node)) {
      if (!UNREACHABLE.has(key)) continue
      const fault = visit(
        isRecord(child) && /^(patternProperties|dependentSchemas|\$defs|definitions)$/.test(key)
          ? Object.values(child)
          : child,
        path,
        false,
      )
      if (fault) return fault
    }
    return undefined
  }
  return visit(schema, [], true) ?? params
}

/** `Mcp-Param-*` headers for the annotated arguments that hold a primitive value. */
export function paramHeaders(params: ReadonlyArray<HeaderParam>, args: unknown) {
  return Object.fromEntries(
    params.flatMap((param) => {
      const value = param.path.reduce<unknown>((node, key) => (isRecord(node) ? node[key] : undefined), args)
      const text =
        typeof value === "string"
          ? value
          : typeof value === "boolean" ||
              (typeof value === "number" &&
                Number.isFinite(value) &&
                (!Number.isInteger(value) || Number.isSafeInteger(value)))
            ? String(value)
            : undefined
      if (text === undefined) return []
      // Values that are not plain visible ASCII, or would be read as the sentinel, travel as base64.
      const plain =
        text !== "" && text === text.trim() && /^[\t\x20-\x7e]*$/.test(text) && !/^=\?base64\?.*\?=$/.test(text)
      return [[`Mcp-Param-${param.header}`, plain ? text : `=?base64?${Buffer.from(text).toString("base64")}?=`]]
    }),
  )
}

/** Fails closed: a schema that can't be compiled gives undefined. Never coerces or strips fields. */
export function matcher(schema: Record<string, unknown>) {
  const codec = codecFor(schema)
  if (!codec) return undefined
  const decode = Schema.decodeUnknownOption(codec, { onExcessProperty: "error" })
  return (value: unknown) => Option.isSome(decode(value))
}
