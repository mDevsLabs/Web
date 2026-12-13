export * as AISDKNative from "./aisdk-native.js"

import { isRecord } from "@mdevs/mai-util/record"
import { Effect, Option, Schema, Struct } from "effect"
import type { Provider } from "./provider.js"

export const AISDK_PREFIX = "aisdk:"
export const SAP_AI_CORE_PACKAGES: readonly string[] = []
export const isAISDK = (value: string | undefined): value is string => value?.startsWith(AISDK_PREFIX) ?? false
export const aisdk = (value: string) => (isAISDK(value) ? value : `${AISDK_PREFIX}${value}`)

export function packageName(value: string): string
export function packageName(value: undefined): undefined
export function packageName(value: string | undefined): string | undefined
export function packageName(value: string | undefined) {
  if (value === undefined || !isAISDK(value)) return value
  return value.slice(AISDK_PREFIX.length)
}

type Json = Schema.Schema.Type<typeof Schema.Json>
const JsonRecord = Schema.Record(Schema.String, Schema.Json)
const decodeJsonRecord = Schema.decodeUnknownSync(JsonRecord)

export function mergeOverlay(
  base: Readonly<Record<string, unknown>> | undefined,
  overlay: Readonly<Record<string, unknown>> | undefined,
): Record<string, Json> | undefined {
  if (base === undefined) return overlay && decodeJsonRecord({ ...overlay })
  if (overlay === undefined) return decodeJsonRecord({ ...base })
  return decodeJsonRecord(mergeRecord(base, overlay))
}

function mergeRecord(
  base: Readonly<Record<string, unknown>>,
  overlay: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    new Set([...Object.keys(base), ...Object.keys(overlay)]).values().map((key): [string, unknown] => {
      const left = base[key]
      const right = overlay[key]
      if (right === undefined) return [key, left]
      if (isRecord(left) && isRecord(right)) return [key, mergeRecord(left, right)]
      return [key, right]
    }),
  )
}

export function mergeHeaders(
  base: Readonly<Record<string, string>> | undefined,
  overlay: Readonly<Record<string, string>> | undefined,
) {
  if (base === undefined) return overlay && { ...overlay }
  if (overlay === undefined) return { ...base }
  return Object.fromEntries(
    [...Object.entries(base), ...Object.entries(overlay)]
      .reduce((result, entry) => {
        result.set(entry[0].toLowerCase(), entry)
        return result
      }, new Map<string, [string, string]>())
      .values(),
  )
}

type Overlays = {
  settings?: Provider.Settings
  headers?: Record<string, string>
  body?: Record<string, unknown>
}

type Target<ID extends string> = Overlays & {
  package?: string
  variants?: (Overlays & { id: ID })[]
}

type Context = {
  readonly providerID: string
  readonly canonical?: string
  readonly modelID?: string
  readonly shape?: "responses" | "completions"
}

const PACKAGES: Readonly<Record<string, string>> = {
  "@ai-sdk/openai-compatible": "@mdevs/mai-ai/providers/openai-compatible",
}

export function native(npm: string, _context: Context & { readonly settings?: Provider.Settings }): string | undefined {
  return Object.hasOwn(PACKAGES, npm) ? PACKAGES[npm] : undefined
}

function resolve(
  specifier: string,
  context: Context & { readonly settings?: Provider.Settings; readonly builtins: ReadonlySet<string> },
): string | undefined {
  const npm = packageName(specifier)
  if (isAISDK(specifier) || Object.hasOwn(PACKAGES, npm)) {
    return native(npm, context)
  }
  return context.builtins.has(npm) ? npm : undefined
}

const lenient = <S extends Schema.Top>(schema: S) =>
  Schema.optional(Schema.UndefinedOr(schema).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(undefined)))))

const Legacy = Schema.StructWithRest(
  Schema.Struct({
    apiKey: lenient(Schema.String),
    baseURL: lenient(Schema.String),
    headers: lenient(Schema.Record(Schema.String, Schema.String)),
    extraBody: lenient(Schema.Record(Schema.String, Schema.Unknown)),
  }),
  [Schema.Record(Schema.String, Schema.Any)],
)
// biome-ignore lint/correctness/noUnusedVariables: alias de type compagnon du schéma
type Legacy = typeof Legacy.Type
const decode = Schema.decodeUnknownSync(Legacy)

export function rewrite<ID extends string>(
  target: Target<ID>,
  input: Context & { readonly specifier: string | undefined; readonly builtins: ReadonlySet<string> },
) {
  if (input.specifier === undefined) return
  const settings = decode(target.settings ?? {})
  const replacement = resolve(input.specifier, { ...input, settings })
  if (!replacement) return

  const kept = Struct.omit(settings, ["headers", "extraBody"])
  if (target.package !== undefined || replacement !== input.specifier) target.package = replacement
  const identity =
    replacement === "@mdevs/mai-ai/providers/openai-compatible" && !input.builtins.has(input.specifier)
      ? { provider: input.canonical ?? input.providerID }
      : {}
  target.settings = target.settings === undefined ? undefined : { ...kept, ...identity }
  target.headers = mergeHeaders(settings.headers, target.headers)
  target.body = mergeOverlay(settings.extraBody, target.body)
  target.variants = target.variants?.map((variant) => {
    const vs = decode(variant.settings ?? {})
    const vKept = Struct.omit(vs, ["headers", "extraBody"])
    const headers = mergeHeaders(vs.headers, variant.headers)
    const body = mergeOverlay(vs.extraBody, variant.body)
    return {
      id: variant.id,
      ...(variant.settings === undefined ? {} : { settings: vKept }),
      ...(headers === undefined ? {} : { headers }),
      ...(body === undefined ? {} : { body }),
    }
  })
}
