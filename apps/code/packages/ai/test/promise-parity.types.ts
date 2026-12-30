import type { Effect, Schema, Stream } from "effect"
import type * as PromiseModule from "../src/index.js"
import type { Client, JobStatus, LoopStream, PollOptions, RunOptions } from "../src/index.js"
import type * as EffectModule from "../src/effect.js"
import type { ai, Media } from "../src/effect.js"
import type { Json, JsonObject, PromiseRequest } from "../src/schema/options.js"
import type { mai } from "../src/providers.js"

// The Promise `ai` mirrors the Effect `ai`: same namespaces, methods, arguments and results. The only allowed differences
// are `RunOptions` (`signal`, `middleware`) in place of the Effect-typed `http` middleware, polling and request `http` time
// limits and `webSocket` session times in milliseconds instead of `Duration`, Promise for Effect and AsyncIterable for Stream (in results and arguments).

type Equal<A, B> = [A, B] extends [B, A] ? true : false
type Assert<T extends Record<string, true>> = T

type PromiseAI = Omit<Client, "dispose" | typeof Symbol.asyncDispose>
type EffectAI = typeof ai
// Effect values with no Promise counterpart: Promise tools throw instead of failing with `ToolFailure`, `ai.loop`
// runs their tools itself, and Effect Schema objects (`AIErrorReason`, `Media.*` schemas) are types-only on Promise.
type EffectOnly = "ToolFailure" | "ToolRuntime" | "AIErrorReason"
type MediaEffectOnly = "AspectRatio" | "AssetEncoded" | "AssetSchema" | "ImageAssetSchema" | "Info" | "Kind" | "Source"
type ApiEffectOnly = "with"
type Namespaces = "media" | "image" | "video" | "speech" | "transcription"

type Signatures<F> = F extends {
  (...args: infer A1): infer R1
  (...args: infer A2): infer R2
  (...args: infer A3): infer R3
}
  ? [A1, R1] | [A2, R2] | [A3, R3]
  : F extends { (...args: infer A1): infer R1; (...args: infer A2): infer R2 }
    ? [A1, R1] | [A2, R2]
    : F extends (...args: infer A) => infer R
      ? [A, R]
      : never

type Positional<P> = P extends readonly [infer A, ...infer Rest]
  ? [Iterated<WithoutRunOptions<A>>, ...Positional<Rest>]
  : []
// The Promise side takes and builds requests with `http` time limits in milliseconds.
type Milliseconds<T> = T extends { readonly http?: unknown } ? PromiseRequest<T> : T
type MillisecondArgs<P> = { readonly [K in keyof P]: Milliseconds<P[K]> }
type Iterated<T> = T extends Stream.Stream<infer A, infer _E, infer _R> ? AsyncIterable<A> : T
// Paired with its keys: an options bag of optional fields is otherwise assignable to `{}` and back.
type Options<P> = P extends readonly [unknown, ...infer Rest]
  ? Options<Rest>
  : P extends readonly [(infer O)?]
    ? Keyed<WithoutRunOptions<Polled<NonNullable<O>>>>
    : Keyed<{}>
type Keyed<T> = [keyof T, T]
// The Promise side swaps the Effect-typed `http` middleware for `RunOptions.middleware`, and takes `webSocket` times in
// milliseconds (`test/durations.types.ts` checks them).
type WithoutRunOptions<T> = T extends object ? Omit<T, keyof RunOptions | "http" | "webSocket"> : T
// The Promise side polls in milliseconds.
type Polled<T> = "poll" extends keyof T ? Omit<T, "poll"> & { readonly poll?: PollOptions } : T

type PromisedResult<A> = A extends EffectModule.JobStatus ? JobStatus : A

type Promised<R> =
  R extends Effect.Effect<infer A, infer _E, infer _R>
    ? Promise<PromisedResult<A>>
    : R extends Stream.Stream<infer A, infer _E, infer _R>
      ? AsyncIterable<A>
      : R

type EffectShape<F> =
  Signatures<F> extends infer S
    ? S extends [infer A, infer R]
      ? [Positional<MillisecondArgs<A>>, Options<A>, Milliseconds<Promised<R>>]
      : never
    : never
// Promise `ai.loop` adds `.collect()` on its returned stream; Effect uses `StreamEvent.collect`.
type PlainResult<R> = R extends LoopStream ? AsyncIterable<PromiseModule.StreamEvent> : R
type PromiseShape<F> =
  Signatures<F> extends infer S
    ? S extends [infer A, infer R]
      ? [Positional<A>, Options<A>, PlainResult<R>]
      : never
    : never

export type Drift<Promise, Effect> = {
  readonly [K in keyof Promise | keyof Effect]: K extends keyof Promise
    ? K extends keyof Effect
      ? Equal<PromiseShape<Promise[K]>, EffectShape<Effect[K]>>
      : "missing in Effect"
    : "missing in Promise"
}

type Same<A, B> = [Exclude<A, B> | Exclude<B, A>] extends [never]
  ? true
  : { readonly drift: Exclude<A, B> | Exclude<B, A> }

type StreamEventSchemaKeys =
  | keyof Schema.Top
  | "members"
  | "cases"
  | "guards"
  | "match"
  | "discriminants"
  | "isAnyOf"
  | "mapMembers"
  | "matchOrElse"
  | "tag"

export type Checks = [
  Assert<{ exports: Same<keyof typeof PromiseModule, Exclude<keyof typeof EffectModule, EffectOnly>> }>,
  Assert<{ media: Same<keyof typeof PromiseModule.Media, Exclude<keyof typeof EffectModule.Media, MediaEffectOnly>> }>,
  Assert<{ api: Same<keyof typeof PromiseModule.Api, Exclude<keyof typeof EffectModule.Api, ApiEffectOnly>> }>,
  Assert<{
    streamEvent: Same<
      keyof typeof PromiseModule.StreamEvent,
      Exclude<keyof typeof EffectModule.StreamEvent, StreamEventSchemaKeys | "collect">
    >
  }>,
  Assert<{ modelID: Equal<PromiseModule.ModelID, EffectModule.ModelID> }>,
  Assert<{ providerID: Equal<PromiseModule.ProviderID, EffectModule.ProviderID> }>,
  Assert<{ imageAsset: Equal<PromiseModule.Media.ImageAsset, EffectModule.Media.ImageAsset> }>,
  Assert<{ message: Equal<PromiseModule.Message, EffectModule.Message> }>,
  Assert<{ streamEventType: Equal<PromiseModule.StreamEvent, EffectModule.StreamEvent> }>,
  Assert<{ textPart: Equal<PromiseModule.TextPart, EffectModule.TextPart> }>,
  Assert<{ toolDefinition: Equal<PromiseModule.ToolDefinition, EffectModule.ToolDefinition> }>,
  Assert<{ toolDefinitionInput: Equal<PromiseModule.ToolDefinition.Input, EffectModule.ToolDefinition.Input> }>,
  Assert<{ userInput: Equal<PromiseModule.Message.UserInput, EffectModule.Message.UserInput> }>,
  Assert<{ json: Equal<Json, Schema.Json> }>,
  Assert<{ jsonObject: Equal<JsonObject, Schema.JsonObject> }>,
  Assert<{
    compaction: Equal<
      Parameters<typeof PromiseModule.StreamEvent.compaction>,
      Parameters<typeof EffectModule.StreamEvent.compaction>
    >
  }>,
  Assert<{ keys: Same<keyof PromiseAI, keyof EffectAI> }>,
  Assert<Drift<Omit<PromiseAI, Namespaces>, Omit<EffectAI, Namespaces>>>,
  Assert<Drift<PromiseAI["media"], EffectAI["media"]>>,
  Assert<Drift<PromiseAI["image"], EffectAI["image"]>>,
  Assert<Drift<PromiseAI["video"], EffectAI["video"]>>,
  Assert<Drift<PromiseAI["speech"], EffectAI["speech"]>>,
  Assert<Drift<PromiseAI["transcription"], EffectAI["transcription"]>>,
]

declare const promiseAI: PromiseAI
declare const maiImage: ReturnType<ReturnType<typeof mai>["image"]>
declare const maiSpeech: ReturnType<ReturnType<typeof mai>["speech"]>
declare const maiTranscription: ReturnType<ReturnType<typeof mai>["transcription"]>
declare const audioAsset: Media.Asset

// Pre-built media requests remain accepted by Promise media calls.
void promiseAI.image.generate(promiseAI.image.request({ model: maiImage, prompt: "cat" }))
void promiseAI.image.stream(promiseAI.image.request({ model: maiImage, prompt: "cat" }))
void promiseAI.image.start(promiseAI.image.request({ model: maiImage, prompt: "cat" }))
void promiseAI.speech.generate(promiseAI.speech.request({ model: maiSpeech, text: "hi" }))
void promiseAI.speech.stream(promiseAI.speech.request({ model: maiSpeech, text: "hi" }))
void promiseAI.transcription.generate(
  promiseAI.transcription.request({ model: maiTranscription, audio: "https://example.com/a.mp3" }),
)
void promiseAI.transcription.stream(
  promiseAI.transcription.request({ model: maiTranscription, audio: "https://example.com/a.mp3" }),
)
void promiseAI.transcription.start(
  promiseAI.transcription.request({ model: maiTranscription, audio: "https://example.com/a.mp3" }),
)

// Promise media calls infer and check model-specific `native` options (not widened by an unparameterized request union).
// @ts-expect-error quality must match the image model's native options
void promiseAI.image.generate({ model: maiImage, prompt: "cat", native: { quality: 12345 } })
// @ts-expect-error quality must match the image model's native options
void promiseAI.image.stream({ model: maiImage, prompt: "cat", native: { quality: 12345 } })
// @ts-expect-error quality must match the image model's native options
void promiseAI.image.start({ model: maiImage, prompt: "cat", native: { quality: 12345 } })
void promiseAI.speech.generate({
  model: maiSpeech,
  text: "hi",
  // @ts-expect-error stream_format must be "sse" | "audio"
  native: { stream_format: 123 },
})
// @ts-expect-error stream_format must be "sse" | "audio"
void promiseAI.speech.stream({ model: maiSpeech, text: "hi", native: { stream_format: 123 } })
void promiseAI.transcription.generate({
  model: maiTranscription,
  audio: audioAsset,
  // @ts-expect-error temperature must be a number
  native: { temperature: "warm" },
})
void promiseAI.transcription.stream({
  model: maiTranscription,
  audio: audioAsset,
  // @ts-expect-error temperature must be a number
  native: { temperature: "warm" },
})
// @ts-expect-error temperature must be a number
void promiseAI.transcription.start({ model: maiTranscription, audio: audioAsset, native: { temperature: "warm" } })
