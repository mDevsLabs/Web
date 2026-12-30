import type { TextRequest } from "@mdevs/mai-ai/effect"
import type { SessionError } from "@mdevs/mai-schema/session-error"
import { Context, type Effect, type Fiber } from "effect"
import type { SessionContext } from "../context.js"
import type { SessionMessage } from "../message.js"
import type { SessionModelRequest } from "../model-request.js"
import type { SessionUsage } from "../usage.js"
import type { State } from "../../state.js"

export type Settings = {
  auto: boolean
  /** Room kept free below the model's limits before compacting: a share such as "20%", or tokens. Unset keeps 15%, and at least 16k, free. */
  buffer?: number | string
  /** Tokens of recent conversation kept verbatim beside the summary. */
  keep: number
  /** Summarize in the background as the context nears the threshold, so automatic compaction can swap it in. */
  background: boolean
}

export type Editor = {
  configure: (settings: Partial<Settings>) => void
}

/** A prompt's size: `measured` is what the provider reported at the latest response, `estimated` is the text since. */
export type Estimate = { readonly measured: number; readonly estimated: number }

export type Trigger =
  /** `overflow`: the provider just rejected this context as too long. `estimate` is `estimatePrompt(context)`. */
  | { readonly reason: "auto" | "overflow"; readonly context: SessionContext.Loaded; readonly estimate?: Estimate }
  /** `inputID` is the `/compact` inbox item, whose message shows the outcome. */
  | { readonly reason: "manual"; readonly context: SessionContext.Loaded; readonly inputID: SessionMessage.ID }

export type Outcome =
  /** Only `auto` skips: the context fits, or automatic compaction is off. */
  | { readonly status: "skipped" }
  | { readonly status: "completed" }
  | { readonly status: "failed"; readonly error: SessionError.Error }

export interface Interface extends State.Transformable<Editor> {
  readonly compact: (trigger: Trigger) => Effect.Effect<Outcome>
  /**
   * Starts a background summary when the context nears the threshold. Never waits for it. Loads `context` only when
   * background summaries are on. `estimate`, when given, is `estimatePrompt` of the loaded context.
   */
  readonly precompute: <E>(
    context: Effect.Effect<SessionContext.Loaded, E>,
    estimate?: Estimate,
  ) => Effect.Effect<void, E>
  /** Stops and drops a background summary still being written, so an interrupted Session sends no more requests. */
  readonly cancel: (sessionID: SessionContext.Loaded["session"]["id"]) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-SessionCompaction") {}

/**
 * A summary fills `text`, and references the messages it keeps verbatim with `metadata.keepID`; history
 * rebuilds their text from that. A native compaction fills `native.messages` with its replacement window.
 */
export type CompactionResult = {
  readonly text: string
  readonly native?: SessionMessage.Native
  readonly metadata?: Record<string, unknown>
}

export type Failure = {
  readonly error: SessionError.Error
}

export type Prepared = Effect.Success<ReturnType<SessionModelRequest.Interface["compaction"]>>

export type Streamed = {
  readonly text: string
}

/** A summary run off the critical path: it covers only `messages`, streams no deltas, and bills into `usage`. */
export type Background = {
  readonly messages: ReadonlyArray<SessionMessage.Info>
  readonly usage: (usage: SessionUsage.Recorded) => void
}

/** A background summary of everything before `keepID`, held until automatic compaction is due. */
export type Precomputed = {
  readonly firstID: SessionMessage.ID | undefined
  readonly keepID: SessionMessage.ID
  /** The longest tail since `keepID` that compaction still accepts beside this summary. */
  readonly tailLimit: number
  /** Background summaries that failed since the last compaction, this one included once it has. */
  readonly failures: number
  readonly usage: SessionUsage.Recorded[]
  readonly fiber: Fiber.Fiber<CompactionResult, Failure>
}

export const NOTHING_TO_COMPACT: Failure = {
  error: { type: "compaction.unavailable", message: "Nothing to compact yet" },
}
/** After each "too long" rejection, the next attempt aims at this share of the first rejected request's size. */
export const SHRINK_STEPS = [0.85, 0.7, 0.5, 0.35]
// The least of the window kept free for the last reply before compaction and for the summary itself.
export const RESERVE_MIN = 16_000
/**
 * Share of the window kept free before automatic compaction. Above `RESERVE_MIN`, the margin between it and
 * `summaryRoom` absorbs a large step past the trigger, so the whole conversation still goes out unchanged and reuses
 * the cache. Single steps grew by up to ~22k tokens at p99 in real sessions.
 */
export const RESERVE_SHARE = 0.15
/** A common window size, assumed for the compaction request when the model's window is unknown. */
export const UNKNOWN_WINDOW = 200_000
/** A summary gets at least this much output, or the room left if less, even when the estimate margin leaves less. */
export const SUMMARY_OUTPUT_FLOOR = 32_000
/**
 * How far one exchange of a summary transcript is shortened, in the order the levels apply: whole; tool outputs cut;
 * tool outputs left out and tool inputs cut; only the user's text, cut; omitted.
 */
export const OUTPUTS_CLIPPED = 1
export const OUTPUTS_REMOVED = 2
export const USER_ONLY = 3
export const OMITTED = 4
export const TRANSCRIPT_LEVELS = [0, OUTPUTS_CLIPPED, OUTPUTS_REMOVED, USER_ONLY, OMITTED]
/** Characters kept, from the start and end, of a cut tool input, tool output, or user message. */
export const TRANSCRIPT_CLIP = 2_000
export const IMAGE_TOKEN_ESTIMATE = 1_500
export const PDF_TOKEN_ESTIMATE = 2_000
// Gemini spends about 300 tokens a second on video and 32 on audio. A 1 Mbit/s video is about 167 KB of base64 a
// second, and 128 kbit/s audio about 21 KB, so each token is about 500 or 650 base64 characters. Uncompressed audio
// estimates high, which only compacts early; a request past the window fails.
export const VIDEO_BASE64_PER_TOKEN = 500
export const AUDIO_BASE64_PER_TOKEN = 650
/**
 * Tokens before the ceiling at which a background summary starts. Writing one takes 30–60 s, and in that time the
 * conversation grows by a few thousand tokens at the median but by 25k or more one time in twenty, when large file
 * reads arrive together. How far ahead to start depends on that growth, not on the window, so the lead is fixed.
 */
export const PRECOMPUTE_LEAD = 60_000
/** Prompt caches expire this long after their last use unless the model sets `cache.ttl`. */
export const CACHE_LIFETIME = 5 * 60_000
/** A background summary starts only while this much of the latest response's cache lifetime is left. */
export const CACHE_MARGIN = 30_000
/**
 * The most text a swapped-in summary keeps verbatim beside it, and the tail at which a held summary is replaced, as a
 * share of the budget. Tails are usually far shorter; the limit is there for bursts of large tool inputs or pasted
 * text. At 40%, a swapped-in context stays under about two thirds of the budget even with Claude's tokenizer, so the
 * next cycle keeps room; a longer tail makes compaction summarize from scratch instead.
 */
export const PRECOMPUTED_TAIL_SHARE = 0.4
/** Failed background summaries after which no new one starts until the next compaction. */
export const PRECOMPUTE_MAX_FAILURES = 2
export const DURATION_UNITS = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }

export const SUMMARY_TEMPLATE = `You MUST use this format for your response (you may omit sections that aren't applicable). Do not include the <template> tags in your response.
<template>
## Objective
- [one or two brief sentences describing what the user is trying to accomplish]

## Requirements
- [constraints, preferences, requirements, and scope boundaries stated by the user, or "(none)"]

## Decisions
- [decisions already made and why, or "(none)"]

## Work State
Break the objective into smaller goals and report which are completed, which are being worked on, and which are blocked.
### Completed
- [goals that have been completed; otherwise "(none)"]

### Active
- [goals currently being worked on; otherwise "(none)"]

### Blocked
- [anything blocking progress, and why; otherwise "(none)"]

## Next Move
1. [ordered list of next actions, or "(none)"]

## Relevant Files
List the files and directories, other than the current working directory, that another agent would need to open to continue this work. Include at most 15, most important first. Do not list every file that was read or changed. Include paths outside the current working directory when relevant. If none, write "(none)".
- \`[file or directory path]\`: [brief reason it matters]

## Important Context
- [facts the next agent cannot continue without and cannot easily find on its own; or "(none)"]
</template>`

export const SUMMARY_RULES = `Rules:
- Keep each section concise. Use terse, single-line bullets, not prose paragraphs or nested lists.
- Prefer short references over detailed restatement. It is fine to leave out information the next agent can recover from the code or the files listed above.
- Preserve exact file paths, symbols, commands, error strings, URLs, and identifiers.
- Carry forward only user questions or requests that remain unanswered or require further action. Do not repeat ones that newer history has answered or resolved. Preserve exact wording when carrying one forward.
- Preserve consequential workflow state, including whether changes are uncommitted, committed, pushed, under review, or merged.
- Do not mention the summary process or that context was compacted.`

export const buildPrompt = (update: boolean, legacy = false) => {
  const shared = [
    "Summarize only what the user and the assistant said and did. Leave out instructions and setup the assistant was given rather than told by the user: repository conventions, instruction files such as AGENTS.md, and environment details like this session's ID. The next agent receives current versions of all of these separately.",
    SUMMARY_TEMPLATE,
    SUMMARY_RULES,
    "Do not continue the task or call tools.",
    "Return only the structured summary in the requested format. Do not include a preamble, explanation, or other commentary.",
  ]
  if (!update) {
    return [
      "You MUST summarize the conversation above into a structured summary that will be given to another agent to resume the work.",
      ...shared,
    ].join("\n\n")
  }
  return [
    "Update the existing checkpoint in the conversation above into one consolidated summary.",
    // Before #48058 (Sep 2026), summaries kept nearly everything: every file touched, per-edit changelogs,
    // restated AGENTS.md conventions, and an "Additional Context" section that grew on every update. The
    // preserve-first update prompt would carry that detail forward indefinitely, so a checkpoint from that
    // template is rewritten once at the current level of detail. The rewrite uses the new headings, so later
    // updates skip this. Remove once no session still in use has a latest checkpoint older than #48058.
    ...(legacy
      ? [
          "The existing checkpoint was written with an earlier format that recorded far more detail than this one asks for. Rewrite it at the level of detail described below rather than carrying its detail forward. Keep its requirements, decisions, and open questions; they came from earlier conversation with the user.",
        ]
      : []),
    "Newer history always takes precedence over the existing checkpoint. Preserve previous information unless newer history clearly contradicts, supersedes, resolves, or makes it stale. If something is no longer relevant to continuing the work, you may remove it.",
    "Incorporate newer requirements, decisions, progress, and context. Reconcile Work State and Next Move: move completed work out of Active, remove resolved blockers and answered questions, and preserve unresolved or pending work.",
    "Return only the updated Markdown sections. Do not reproduce the `<conversation-checkpoint>`, `<summary>`, `<recent-context>`, `<subagents>`, or `<background-work>` wrapper tags from the previous checkpoint.",
    ...shared,
  ].join("\n\n")
}

export const NUDGE =
  "The previous response did not fill in the required summary template. Do not call tools. Return the summary as text using the exact section headings from the template."

/** Summaries written with the previous template carry this catch-all heading. */
export const LEGACY_HEADING = "## Additional Context"
export type { TextRequest }
