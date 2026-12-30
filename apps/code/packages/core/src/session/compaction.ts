export * as SessionCompaction from "./compaction.js"

import { AI, ai, AIError, Message, type Usage } from "@mdevs/mai-ai/effect"
import type { SessionCompactionResult } from "@mdevs/mai-plugin/effect/session"
import type { SessionError } from "@mdevs/mai-schema/session-error"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { Cause, Clock, Context, DateTime, Effect, Exit, Fiber, Layer, Result, Scope, Stream } from "effect"
import { Agent } from "../agent.js"
import { Bus } from "../bus.js"
import { Database } from "../database/database.js"
import { aiClient } from "../effect/app-node-platform.js"
import { Job } from "../job.js"
import { Model } from "../model.js"
import { State } from "../state.js"
import { Token } from "../util/token.js"
import { SessionCompactionBackground } from "./compaction-background.js"
import { SessionCompactionSubagents } from "./compaction-subagents.js"
import type { SessionContext } from "./context.js"
import { SessionEvent } from "./event.js"
import { SessionHistory } from "./history.js"
import type { SessionMessage } from "./message.js"
import { SessionModelRequest } from "./model-request.js"
import { SessionRecentText } from "./recent-text.js"
import { SessionRunnerModel } from "./runner/model.js"
import { SessionRunnerRetry } from "./runner/retry.js"
import { toLLMMessages } from "./runner/to-llm-message.js"
import { SessionStore } from "./store.js"
import { contentFilterError, toSessionError } from "./to-session-error.js"
import { SessionUsage } from "./usage.js"
import {
  cacheLifetime,
  calculateCeiling,
  estimateContext,
  estimateMedia,
  estimatePart,
  estimatePrompt,
  estimateRequest,
  fitOutput,
  flattenMessage,
  hasMeasuredPrompt,
  heldIndex,
  inputWindow,
  measuredPrompt,
  previousCompaction,
  promptTokens,
  recentUserMessages,
  retainedUserMessages,
  splitConversation,
  summaryRoom,
  tailLimit,
  tailTokens,
  total,
  transcript,
  withoutTail,
} from "./compaction/estimate.js"
import {
  type Background,
  CACHE_MARGIN,
  type CompactionResult,
  type Editor,
  type Estimate,
  type Failure,
  type Interface,
  LEGACY_HEADING,
  type TextRequest,
  NOTHING_TO_COMPACT,
  NUDGE,
  OMITTED,
  type Outcome,
  PRECOMPUTE_LEAD,
  PRECOMPUTE_MAX_FAILURES,
  type Precomputed,
  type Prepared,
  SHRINK_STEPS,
  SUMMARY_TEMPLATE,
  Service,
  type Settings,
  type Streamed,
  TRANSCRIPT_LEVELS,
  type Trigger,
  UNKNOWN_WINDOW,
  buildPrompt,
} from "./compaction/types.js"

export {
  Service,
  buildPrompt,
  calculateCeiling,
  estimateContext,
  estimateMedia,
  estimatePart,
  estimatePrompt,
  inputWindow,
  promptTokens,
  recentUserMessages,
  type Editor,
  type Estimate,
  type Interface,
  type Outcome,
  type Settings,
  type Trigger,
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const bus = yield* Bus.Service
    const jobs = yield* Job.Service
    const llm = yield* AI.Service
    const catalog = yield* Model.Service
    const models = yield* SessionRunnerModel.Service
    const db = (yield* Database.Service).db
    const requests = yield* SessionModelRequest.Service
    const store = yield* SessionStore.Service

    const scope = yield* Scope.Scope
    const precomputed = new Map<SessionContext.Loaded["session"]["id"], Precomputed>()

    const state = State.create<Settings, Editor>({
      name: "session-compaction",
      initial: () => ({ auto: true, keep: 15_000, background: true }),
      editor: (settings) => ({
        configure: (update) => {
          Object.assign(settings, update)
        },
      }),
    })

    /** The model that writes the summary, and the request size it aims for. */
    const selectModel = Effect.fnUntraced(function* (
      context: SessionContext.Loaded,
      buffer: Settings["buffer"],
      native: boolean,
    ) {
      const agent = native ? undefined : yield* agents.get(Agent.ID.make("compaction"))
      const model =
        (agent?.model &&
          (yield* models
            .resolve({ ...context.session, model: agent.model }, catalog.available, {
              kind: "compaction",
              agent: agent.id,
            })
            .pipe(Effect.orElseSucceed(() => undefined)))) ??
        context.model
      const ceiling = calculateCeiling(model.limit, buffer)
      // An unknown window never triggers auto compaction, but the compaction request still needs a size to aim for.
      const cap = Number.isFinite(ceiling)
        ? ceiling
        : calculateCeiling({ ...model.limit, context: UNKNOWN_WINDOW }, buffer)
      return { context: model === context.model ? context : { ...context, model }, cap }
    })

    const compact = Effect.fn("SessionCompaction.compact")(function* (trigger: Trigger): Effect.fn.Return<Outcome> {
      const settings = state.get()
      const context = trigger.context

      // Only the user compacts when automatic compaction is off, overflow included.
      if (trigger.reason !== "manual" && !settings.auto) return { status: "skipped" }
      if (
        trigger.reason === "auto" &&
        !due(context, calculateCeiling(context.model.limit, settings.buffer), trigger.estimate)
      )
        return { status: "skipped" }
      const held = precomputed.get(context.session.id)
      precomputed.delete(context.session.id)
      const native = context.model.compaction?.type === "native"
      const model = yield* selectModel(context, settings.buffer, native)
      // The provider just rejected this context, so the estimate ran low; the first attempt already aims below it.
      const budget =
        trigger.reason === "overflow"
          ? Math.min(model.cap, Math.floor(total(trigger.estimate ?? estimatePrompt(context)) * SHRINK_STEPS[0]))
          : model.cap

      const selected = model.context === context ? trigger : { ...trigger, context: model.context }
      // The runner opened the manual compaction's message when it delivered the `/compact` item. An automatic one
      // opens here, before any wait, so a background summary still being written shows as a running compaction.
      if (trigger.reason !== "manual")
        yield* bus.publish(SessionEvent.Compaction.Started, { sessionID: context.session.id, reason: "auto" })
      const swapped = held ? yield* usePrecomputed(selected, held, budget, native) : undefined
      const compaction = swapped
        ? Effect.succeed(swapped)
        : native
          ? compactNatively(selected, budget, settings.keep)
          : summarize(selected, budget, settings.keep)
      return yield* compaction.pipe(
        Effect.matchEffect({
          // A window replays only on the model it is stamped with. One a hook supplied for a summary was not written by
          // the compaction agent's model, so it belongs to the session's model.
          onSuccess: (result) => publish(result.native === undefined ? selected : trigger, result),
          onFailure: (failure) => publish(selected, failure),
        }),
      )
    })

    /**
     * Once the context is within `PRECOMPUTE_LEAD` of the ceiling, summarizes everything before the latest response
     * in the background. That is the prefix the provider just processed, so the summary request reads it from the
     * prompt cache. The summary is held, not applied: swapping it in now would rewrite the prefix and throw away the
     * cache for every step until compaction is actually due. One summary is held per Session until compaction takes
     * it, or until it fails or falls too far behind, when a newer response replaces it.
     *
     * On a small window the lead is at most half the room the cycle started with, so the summary still covers more
     * than the previous one.
     */
    const precompute = Effect.fn("SessionCompaction.precompute")(function* <E>(
      load: Effect.Effect<SessionContext.Loaded, E>,
      given?: Estimate,
    ) {
      const settings = state.get()
      if (!settings.background || !settings.auto) return
      const context = yield* load
      if (context.model.compaction?.type === "native") return
      // An unknown window has an infinite ceiling, which this never reaches. Past the ceiling it still starts: at the
      // end of a turn, the next prompt then swaps it in instead of waiting for a summary.
      const ceiling = calculateCeiling(context.model.limit, settings.buffer)
      const estimate = given ?? estimatePrompt(context)
      const first = context.messages.find((message) => hasMeasuredPrompt(message, context.model.ref))
      const cycleStart = first?.type === "assistant" && first.tokens ? promptTokens(first.tokens) : 0
      if (total(estimate) < ceiling - Math.min(PRECOMPUTE_LEAD, (ceiling - cycleStart) / 2)) return
      yield* startSummary(context)
    })

    const startSummary = Effect.fnUntraced(function* (context: SessionContext.Loaded) {
      const settings = state.get()
      const anchorIndex = context.messages.findLastIndex((message) => hasMeasuredPrompt(message, context.model.ref))
      const anchor = context.messages[anchorIndex]
      if (anchorIndex <= 0 || anchor?.type !== "assistant" || !anchor.tokens) return

      const sessionID = context.session.id
      const existing = precomputed.get(sessionID)
      const exit = existing?.fiber.pollUnsafe()
      const failed = exit !== undefined && Exit.isFailure(exit)
      const failures = (existing?.failures ?? 0) + (failed ? 1 : 0)
      if (existing) {
        const index = heldIndex(existing, context)
        if (index >= 0 && !failed && tailTokens(context, index) <= existing.tailLimit) return
        // Summarizing up to the same response again would repeat the same request.
        if (index >= 0 && (existing.keepID === anchor.id || failures >= PRECOMPUTE_MAX_FAILURES)) return
        yield* Effect.logInfo("background compaction replaced", {
          sessionID,
          keepID: existing.keepID,
          reason: index < 0 ? "history changed" : failed ? "failed" : "fell behind",
        })
        yield* Fiber.interrupt(existing.fiber)
        precomputed.delete(sessionID)
      }
      // After a model switch nothing is cached for the new model yet; wait until its first response has written it.
      if (
        anchor.model.providerID !== context.model.ref.providerID ||
        anchor.model.id !== context.model.ref.id ||
        anchor.model.variant !== context.model.ref.variant
      )
        return
      // The same once the latest response is older than the cache lifetime, as when the user comes back from a
      // break: the summary would write the whole prefix again, at the same time as the next request.
      const age = (yield* Clock.currentTimeMillis) - DateTime.toEpochMillis(anchor.time.created)
      if (age > cacheLifetime(context.model.cache?.ttl) - CACHE_MARGIN) return

      const model = yield* selectModel(context, settings.buffer, false)
      const usage: SessionUsage.Recorded[] = []
      const fiber = yield* summarize({ reason: "auto", context: model.context }, model.cap, settings.keep, {
        messages: context.messages.slice(0, anchorIndex),
        usage: (recorded) => usage.push(recorded),
      }).pipe(
        Effect.tapCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logWarning("background compaction failed", { sessionID, keepID: anchor.id, cause }),
        ),
        Effect.withSpan("SessionCompaction.background", {
          attributes: { "session.id": sessionID, "compaction.keep_id": anchor.id },
        }),
        Effect.forkIn(scope),
      )
      precomputed.set(sessionID, {
        firstID: context.messages[0]?.id,
        keepID: anchor.id,
        tailLimit: tailLimit(model.cap),
        failures,
        usage,
        fiber,
      })
    })

    const cancel = Effect.fnUntraced(function* (sessionID: SessionContext.Loaded["session"]["id"]) {
      const held = precomputed.get(sessionID)
      // A finished summary costs nothing to keep, and the next compaction can still use it.
      if (!held || held.fiber.pollUnsafe() !== undefined) return
      precomputed.delete(sessionID)
      yield* Effect.logInfo("background compaction discarded", {
        sessionID,
        keepID: held.keepID,
        reason: "interrupted",
      })
      yield* Fiber.interrupt(held.fiber)
    })

    /**
     * The held summary plus everything since it, kept verbatim, when it still describes this conversation and that
     * tail is short. Waits for a summary still being written. Undefined, after stopping the background work, when it
     * cannot be used; compaction then summarizes as usual. A summary is plain text, so it serves any model, but a
     * session that switched to native compaction compacts natively.
     */
    const usePrecomputed = Effect.fnUntraced(function* (
      trigger: Trigger,
      held: Precomputed,
      budget: number,
      native: boolean,
    ): Effect.fn.Return<CompactionResult | undefined> {
      const context = trigger.context
      const index = heldIndex(held, context)
      if (native || index < 0 || tailTokens(context, index) > tailLimit(budget)) {
        yield* Effect.logInfo("background compaction discarded", {
          sessionID: context.session.id,
          keepID: held.keepID,
          reason: native ? "native compaction" : index < 0 ? "history changed" : "tail too long",
        })
        yield* Fiber.interrupt(held.fiber)
        return undefined
      }

      const pending = held.fiber.pollUnsafe() === undefined
      const waitStarted = yield* Clock.currentTimeMillis
      const exit = yield* Fiber.await(held.fiber).pipe(Effect.onInterrupt(() => Fiber.interrupt(held.fiber)))
      yield* Effect.annotateCurrentSpan({
        "compaction.background.pending": pending,
        "compaction.background.wait_ms": (yield* Clock.currentTimeMillis) - waitStarted,
        "compaction.background.failed": Exit.isFailure(exit),
      })
      if (Exit.isFailure(exit)) return undefined
      // Background calls were billed as they finished; the compaction's message still shows what it cost.
      held.usage.forEach((usage) => addSpent(context.session.id, usage))
      return { ...exit.value, metadata: { keepID: held.keepID, ...exit.value.metadata } }
    })

    const due = (context: SessionContext.Loaded, ceiling: number, estimate?: Estimate) => {
      const messages = context.messages
      // A compaction just completed; let the runner rebuild the request from it first.
      const last = messages.at(-1)
      if (last?.type === "compaction" && last.status === "completed") return false
      // An encrypted native window estimates as nothing, so wait for a response to measure it.
      const measured = messages.findLastIndex((message) => hasMeasuredPrompt(message, context.model.ref))
      if (measured < messages.findLastIndex(SessionHistory.isNativeCompaction)) return false
      return total(estimate ?? estimatePrompt(context)) >= ceiling
    }

    const summarize = Effect.fnUntraced(function* (
      trigger: Trigger,
      budget: number,
      keep: number,
      background?: Background,
    ): Effect.fn.Return<CompactionResult, Failure> {
      const context = trigger.context
      const messages = background?.messages ?? context.messages
      const split = splitConversation(messages, keep)
      if (split === undefined) return yield* Effect.fail(NOTHING_TO_COMPACT)
      // A background summary covers all of its messages; what follows them is kept when it is swapped in.
      const keepID = background ? undefined : split.keepID

      const previous = previousCompaction(messages)
      const prompt = buildPrompt(previous !== undefined, previous?.summary.includes(LEGACY_HEADING) ?? false)
      const headings = SUMMARY_TEMPLATE.split("\n").filter((line) => line.startsWith("##"))
      const filled = (text: string) => text.split("\n").some((line) => headings.includes(line.trim()))
      const prepared = yield* prepare(context, messages, budget)
      const measured = trigger.reason === "overflow" ? undefined : measuredPrompt({ ...context, messages })

      const send = (request: TextRequest, size?: Estimate) =>
        Effect.gen(function* () {
          const prompted = fitOutput(
            { ...request, messages: [...request.messages, Message.user(prompt)] },
            context.model.limit,
            size && { ...size, estimated: size.estimated + Token.estimate(prompt) },
          )
          const reply = yield* stream(context, prompted, prepared, background)
          if (filled(reply.text)) return reply

          const nudged = fitOutput(
            { ...prompted, messages: [...prompted.messages, Message.user(NUDGE)] },
            context.model.limit,
            size && { ...size, estimated: size.estimated + Token.estimate(prompt) + Token.estimate(NUDGE) },
          )
          const retry = yield* stream(context, nudged, prepared, background)
          if (filled(retry.text)) return retry
          return yield* Effect.fail<Failure>({
            error: {
              type: "compaction.failed",
              message: retry.text.trim()
                ? "Compaction summary did not match the required template"
                : "Compaction produced no summary",
            },
          })
        })

      const overhead = Token.estimate(prompt) + Token.estimate(NUDGE)
      const fit =
        trigger.reason === "overflow"
          ? budget
          : Math.max(budget, summaryRoom(context.model.limit, prepared.request.maxTokens))
      const result = yield* deliver(
        trigger,
        prepared,
        budget - overhead,
        send,
        {
          fit: fit - overhead,
          history: withoutTail(prepared.request, keepID),
          measured,
          text: trigger.reason === "overflow",
        },
        background,
      )
      if (!keepID) return result
      // A compaction hook may choose its own kept range.
      return { ...result, metadata: { keepID, ...result.metadata } }
    })

    const compactNatively = Effect.fnUntraced(function* (
      trigger: Trigger,
      budget: number,
      keep: number,
    ): Effect.fn.Return<CompactionResult, Failure> {
      const context = trigger.context
      if (!context.messages.some(SessionRecentText.messageToText)) return yield* Effect.fail(NOTHING_TO_COMPACT)
      const unsupported = (message: string) =>
        Effect.fail<Failure>({ error: { type: "provider.unsupported-operation", message } })
      const prepared = yield* prepare(context, context.messages, budget, "session")

      const toResult = (window: ReadonlyArray<Message>, usage: Usage | undefined) =>
        spend(context.session.id, usage && SessionUsage.record(usage, context.model.cost)).pipe(
          Effect.as<CompactionResult>({
            text: "",
            // Plain JSON, not the schema encoder: provider metadata can hold undefined entries, which it rejects.
            native: { messages: JSON.parse(JSON.stringify(window)) },
          }),
        )

      const send = (request: TextRequest) => {
        if (ai.canCompact(request, { mechanism: "trigger" })) {
          return Effect.gen(function* () {
            const retained = yield* retainedUserMessages(db, context.session.id, context.model, keep)
            const response = yield* llm
              .compact(request, { ...prepared.options, mechanism: "trigger" })
              .pipe(Effect.provideContext(prepared.context ?? Context.empty()))
            return yield* toResult([...retained, Message.assistant(response.checkpoint)], response.usage)
          })
        }
        if (ai.canCompact(request)) {
          return llm
            .compact(request, { mechanism: "endpoint", http: prepared.options.http })
            .pipe(Effect.flatMap((response) => toResult(response.replacement, response.usage)))
        }
        return unsupported(`Native compaction is not supported for ${request.model.provider}/${request.model.api.name}`)
      }

      return yield* deliver(trigger, prepared, budget, send)
    })

    const deliver = Effect.fnUntraced(function* (
      trigger: Trigger,
      prepared: Prepared,
      target: number,
      send: (request: TextRequest, size?: Estimate) => Effect.Effect<CompactionResult, AIError | Failure>,
      shrink: {
        readonly fit: number
        readonly history: TextRequest
        readonly measured?: Estimate
        readonly text?: boolean
      } = {
        fit: target,
        history: prepared.request,
      },
      background?: Background,
    ): Effect.fn.Return<CompactionResult, Failure> {
      const context = trigger.context
      if (prepared.event.result) return yield* fromHook(context, prepared.event.result, background)

      const policy = yield* SessionRunnerRetry.policy(context.session.id)
      let rejections = 0
      let rejected: number | undefined
      let asText = shrink.text ?? false
      let fit = shrink.fit

      while (true) {
        const measured = rejections === 0 ? shrink.measured : undefined
        const unchanged = asText
          ? undefined
          : (measured ? total(measured) : estimateRequest(prepared.request)) <= fit
            ? prepared.request
            : estimateRequest(shrink.history) <= target
              ? shrink.history
              : undefined
        const request =
          unchanged ??
          flattenAndDropOldest(shrink.history, context, target) ??
          (rejections > 0
            ? undefined
            : asText
              ? flattenAndDropOldest(shrink.history, context, Number.POSITIVE_INFINITY)
              : shrink.history)
        if (!request) {
          return yield* Effect.fail<Failure>({
            error: {
              type: "compaction.failed",
              message:
                "The compaction request cannot be reduced further without losing the latest exchange or checkpoint",
            },
          })
        }

        const size = request === prepared.request ? measured : undefined
        const attempt = yield* Effect.result(send(request, size))
        if (Result.isSuccess(attempt)) return attempt.success
        const cause = attempt.failure
        if (!(cause instanceof AIError)) return yield* Effect.fail(cause)
        const error = toSessionError(cause)
        const tooLarge = cause.reason._tag === "PayloadTooLarge"

        if (
          (tooLarge || cause.reason._tag === "MediaLimit") &&
          (request === prepared.request || request === shrink.history)
        ) {
          asText = true
          continue
        }

        if (tooLarge || cause.reason._tag === "ContextOverflow") {
          const step = SHRINK_STEPS[rejections]
          if (step === undefined) return yield* Effect.fail<Failure>({ error })
          rejected ??= size ? total(size) : estimateRequest(request)
          if (size || request === shrink.history) asText = true
          target = Math.floor(rejected * step)
          fit = target
          rejections++
          continue
        }

        const decision = yield* policy({
          cause,
          error,
          agent: context.agent.id,
          model: context.model.ref,
          hook: prepared.retry,
          retry: cause.isRetryable,
        })
        if (!decision.retry) return yield* Effect.fail<Failure>({ error })
        yield* Effect.sleep(decision.delay)
      }
    })

    const flattenAndDropOldest = (request: TextRequest, context: SessionContext.Loaded, target: number) => {
      const previous = previousCompaction(context.messages)
      const end =
        request.messages.findLastIndex(
          (message) =>
            (previous !== undefined && message.id === previous.id) ||
            message.content.some((part) => part.type === "compaction"),
        ) + 1
      const summary = previous !== undefined && !SessionHistory.isNativeCompaction(previous) ? previous : undefined
      const lead = summary
        ? toLLMMessages([{ ...summary, metadata: { ...summary.metadata, recent: "" } }], context.model.ref)
        : request.messages.slice(0, end)
      const recent = summary ? SessionRecentText.kept(summary) : ""

      const exchanges = [
        ...(recent ? [TRANSCRIPT_LEVELS.map((level) => (level === OMITTED ? "" : recent))] : []),
        ...request.messages
          .slice(end)
          .reduce<Message[][]>((groups, message) => {
            if (message.role === "user" || groups.length === 0) groups.push([message])
            else groups[groups.length - 1].push(message)
            return groups
          }, [])
          .map((group) =>
            TRANSCRIPT_LEVELS.map((level) =>
              group
                .map((message) => flattenMessage(message, level))
                .filter(Boolean)
                .join("\n"),
            ),
          )
          .filter((renders) => renders[0]),
      ]
      if (exchanges.length === 0) return undefined
      const note = (omitted: number) =>
        omitted ? `[${omitted} older ${omitted === 1 ? "exchange" : "exchanges"} omitted]\n\n` : ""
      const size = (text: string) => (text ? Token.estimate(text) + 1 : 0)
      const room =
        target -
        estimateRequest({ system: request.system, tools: [], messages: lead }) -
        Token.estimate(note(exchanges.length))

      const levels = exchanges.map(() => 0)
      let total = exchanges.reduce((sum, renders) => sum + size(renders[0]), 0)
      const newest = exchanges.length - 1
      for (const level of TRANSCRIPT_LEVELS.slice(1)) {
        for (let index = 0; index < exchanges.length && total > room; index++) {
          if (index === newest && !exchanges[index][level]) continue
          total += size(exchanges[index][level]) - size(exchanges[index][levels[index]])
          levels[index] = level
        }
      }
      if (total > room) return undefined

      const omitted = levels.filter((level, index) => !exchanges[index][level]).length
      const text = exchanges
        .map((renders, index) => renders[levels[index]])
        .filter(Boolean)
        .join("\n\n")
      return { ...request, tools: [], messages: [...lead, Message.user(note(omitted) + text)] }
    }

    const stream = (
      context: SessionContext.Loaded,
      request: TextRequest,
      prepared: Pick<SessionModelRequest.Prepared, "options" | "context">,
      background?: Background,
    ) => {
      const sessionID = context.session.id
      const unusable = (error: SessionError.Error) => Effect.fail<Failure>({ error })

      return llm.stream(request, prepared.options).pipe(
        Stream.provideContext(prepared.context ?? Context.empty()),
        Stream.runFoldEffect(
          (): Streamed => ({ text: "" }),
          (streamed, event): Effect.Effect<Streamed, AIError | Failure> => {
            if (event.type === "text-delta") {
              const next = { ...streamed, text: streamed.text + event.text }
              if (background) return Effect.succeed(next)
              return bus.publish(SessionEvent.Compaction.Delta, { sessionID, text: event.text }).pipe(Effect.as(next))
            }

            if (event.type !== "finish") return Effect.succeed(streamed)
            return spend(sessionID, SessionUsage.record(event.usage, context.model.cost), background?.usage).pipe(
              Effect.andThen((): Effect.Effect<Streamed, AIError | Failure> => {
                switch (event.reason) {
                  case "unknown":
                    return Effect.fail(
                      new AIError({
                        reason: new AIError.Provider({
                          message: "The provider response ended with an unknown finish reason.",
                          problem: "incomplete-stream",
                        }),
                      }),
                    )
                  case "error":
                    return Effect.fail(
                      new AIError({
                        reason: new AIError.Provider({ message: "Compaction generation failed", problem: "unknown" }),
                      }),
                    )
                  case "length":
                    return unusable({
                      type: "compaction.failed",
                      message: "Compaction summary reached the output token limit",
                    })
                  case "content-filter":
                    return unusable(contentFilterError("Compaction summary was blocked by the provider", event.detail))
                  default:
                    return Effect.succeed(streamed)
                }
              }),
            )
          },
        ),
      )
    }

    const prepare = (
      context: SessionContext.Loaded,
      messages: ReadonlyArray<SessionMessage.Info>,
      budget: number,
      webSocket?: "session",
    ) => {
      const base = transcript(context, messages)
      return requests.compaction({
        session: context.session,
        agent: context.agent.id,
        model: context.model,
        tools: context.tools,
        system: base.system,
        messages: base.messages,
        webSocket,
        inputTokens: { measured: Math.min(budget, summaryRoom(context.model.limit)), estimated: 0 },
      })
    }

    const fromHook = (context: SessionContext.Loaded, supplied: SessionCompactionResult, background?: Background) => {
      const usage = supplied.tokens && {
        tokens: supplied.tokens,
        cost: SessionUsage.calculateCost(context.model.cost, supplied.tokens),
      }
      return spend(context.session.id, usage, background?.usage).pipe(
        Effect.as<CompactionResult>({
          text: supplied.summary,
          native: supplied.native,
          metadata: supplied.metadata,
        }),
      )
    }

    const spent = new Map<SessionContext.Loaded["session"]["id"], SessionUsage.Recorded>()
    const addSpent = (sessionID: SessionContext.Loaded["session"]["id"], usage: SessionUsage.Recorded) => {
      const total = spent.get(sessionID)
      spent.set(sessionID, total ? SessionUsage.add(total, usage) : usage)
    }
    const spend = (
      sessionID: SessionContext.Loaded["session"]["id"],
      usage: SessionUsage.Recorded | undefined,
      record = (recorded: SessionUsage.Recorded) => addSpent(sessionID, recorded),
    ) =>
      Effect.gen(function* () {
        if (!usage) return
        record(usage)
        yield* bus.publish(SessionEvent.UsageRecorded, { sessionID, source: "compaction", ...usage })
      })

    const publish = Effect.fnUntraced(function* (
      trigger: Trigger,
      outcome: CompactionResult | Failure,
    ): Effect.fn.Return<Outcome> {
      const context = trigger.context
      const sessionID = context.session.id
      const reason = trigger.reason === "manual" ? "manual" : "auto"
      const usage = spent.get(sessionID)

      if ("error" in outcome) {
        yield* bus.publish(SessionEvent.Compaction.Failed, {
          sessionID,
          reason,
          inputID: trigger.reason === "manual" ? trigger.inputID : undefined,
          error: outcome.error,
          ...usage,
        })
        return { status: "failed", error: outcome.error }
      }

      const lists = {
        subagents: yield* SessionCompactionSubagents.collect(store, jobs, sessionID),
        background: yield* SessionCompactionBackground.collect(jobs, sessionID),
      }
      const listed = Object.fromEntries(Object.entries(lists).filter(([, items]) => items.length > 0))
      const metadata = Object.keys(listed).length > 0 ? { ...listed, ...outcome.metadata } : outcome.metadata

      yield* bus.publish(
        SessionEvent.Compaction.Ended,
        {
          sessionID,
          reason,
          model: context.model.ref,
          credentialID: context.model.credentialID,
          native: outcome.native,
          text: outcome.text,
          ...usage,
        },
        { metadata },
      )
      return { status: "completed" }
    })

    return Service.of({
      transform: state.transform,
      reload: state.reload,
      compact: (trigger) =>
        compact(trigger).pipe(
          Effect.onInterrupt(() =>
            trigger.reason === "manual"
              ? Effect.void
              : publish(trigger, { error: { type: "compaction.interrupted", message: "Compaction was interrupted" } }),
          ),
          Effect.ensuring(Effect.sync(() => spent.delete(trigger.context.session.id))),
        ),
      precompute,
      cancel,
    })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [
    Agent.node,
    Bus.node,
    Database.node,
    Job.node,
    aiClient,
    Model.node,
    SessionModelRequest.node,
    SessionRunnerModel.node,
    SessionStore.node,
  ],
})
