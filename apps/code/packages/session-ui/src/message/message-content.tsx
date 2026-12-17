import { createEffect, createMemo, createSignal, Index, onCleanup, onMount, Show, untrack } from "solid-js"
import { useData } from "../context"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { LinkedText } from "../components/linked-text"
import { useSources } from "../context/sources"
import { SourcesChip } from "../sources/sources-chip"
import { TurnMediaGallery } from "../media/turn-gallery"
import type { TurnMediaFiles } from "../media/turn-media"
import type { TurnSources } from "../sources/sources"
import { TimelineSeparator } from "../components/timeline-separator"
import { TextReveal } from "@mdevs/mai-ui/text-reveal"
import { TextShimmer } from "@mdevs/mai-ui/text-shimmer"
import { BasicTool } from "../components/basic-tool"
import { reasoningHeading } from "../timeline/projection"
import { Card } from "@mdevs/mai-ui/card"
import type {
  SessionMessageAssistant,
  SessionMessageAssistantReasoning,
  SessionMessageCompaction,
} from "@mdevs/mai-client/promise"
import { agentLabel } from "./agent-label"
import { isInterruptedError } from "../timeline/turn-phase-machine"
import {
  createCompactionEntranceState,
  DISPOSED_COMPACTION_ENTRANCE_EVENT,
  GRACE_ELAPSED_EVENT,
  selectCompactionEnter,
  transitionCompactionEntrance,
  type CompactionEntranceEffect,
  type CompactionEntranceEvent,
} from "./compaction-entrance-machine"
import { createCopyFeedback } from "../components/copy"

import {
  MetaItem,
  modelItems,
  MetaItems,
  SentTimeTooltip,
  MessageActionButton,
  PacedMarkdown,
} from "./message-content-parts"
export { PacedMarkdown } from "./message-content-parts"
export { CurrentUserMessageDisplay } from "./message-user-content"

/** A compaction the server admitted but has not started, drawn as the divider a started one opens with. */
export function SessionCompactionQueued() {
  const i18n = useI18n()

  return (
    <div data-component="session-compaction-message">
      <CompactionDivider label={i18n.t("ui.messagePart.compaction.queued")} />
    </div>
  )
}

function CompactionDivider(props: { label: string }) {
  return (
    <div class="py-2">
      <TimelineSeparator label={props.label} />
    </div>
  )
}

export function SessionCompactionMessage(props: { message: SessionMessageCompaction; error: string }) {
  const i18n = useI18n()
  const summary = () => (props.message.status === "failed" ? "" : props.message.summary)

  const error = () => {
    if (props.message.status !== "failed") return ""

    if (props.message.error.type === "aborted" || props.message.error.type === "compaction.interrupted") return ""

    return props.error
  }

  const compact = createMemo(
    () => new Intl.NumberFormat(i18n.locale(), { notation: "compact", maximumFractionDigits: 1 }),
  )

  // Usage of the compaction request itself; the resulting context size only shows on the next assistant step.
  const usage = () => {
    if (props.message.status === "running" || !props.message.tokens) return ""
    const tokens = props.message.tokens
    const input = tokens.input + tokens.cache.read + tokens.cache.write
    const output = tokens.output + tokens.reasoning

    if (input + output <= 0) return ""

    return i18n.t("ui.messagePart.compaction.usage", {
      input: compact().format(input),
      output: compact().format(output),
    })
  }

  const outcome = () => {
    if (props.message.status !== "failed")
      return props.message.status === "completed" && props.message.native?.messages
        ? "ui.messagePart.providerCompaction"
        : "ui.messagePart.compaction"

    if (props.message.error.type === "aborted") return "ui.messagePart.compaction.cancelled"

    if (props.message.error.type === "compaction.interrupted") return "ui.messagePart.compaction.interrupted"

    return "ui.messagePart.compaction.failed"
  }

  const label = createMemo(() => [i18n.t(outcome()), usage()].filter(Boolean).join(" · "))

  return (
    <Show
      when={props.message.reason === "manual" || props.message.status === "failed"}
      fallback={
        <QuietCompaction
          id={props.message.id}
          created={props.message.time.created}
          running={props.message.status === "running"}
          summary={summary()}
          usage={usage()}
        />
      }
    >
      <div data-component="session-compaction-message">
        <Show when={props.message.status !== "failed"}>
          <CompactionDivider label={i18n.t("ui.messagePart.compaction.started")} />
        </Show>
        <Show when={summary().trim()}>
          <div data-component="text-part" data-timeline-part-id={props.message.id}>
            <div data-slot="text-part-body">
              <PacedMarkdown
                text={summary()}
                cacheKey={props.message.id}
                streaming={props.message.status === "running"}
              />
            </div>
          </div>
        </Show>
        <Show when={props.message.status === "running"}>
          <div role="status" class="py-2">
            <BasicTool
              icon="archive"
              trigger={{ title: i18n.t("ui.messagePart.compaction.running") }}
              status="running"
              locked
              hideDetails
            />
          </div>
        </Show>
        <Show when={props.message.status !== "running"}>
          <div class="py-2">
            <TimelineSeparator label={label()} />
          </div>
        </Show>
        <Show when={error()}>
          <Card variant="error" class="error-card">
            <LinkedText text={error()} />
          </Card>
        </Show>
      </div>
    </Show>
  )
}

/**
 * An automatic compaction, drawn as one divider that reads Compacting, then Compacted. Its height never changes, and
 * clicking it opens the summary.
 */
function QuietCompaction(props: { id: string; created: number; running: boolean; summary: string; usage: string }) {
  const i18n = useI18n()
  const [open, setOpen] = createSignal(false)
  // A new one waits out the grace before showing Compacting; one that ends inside it, as a precomputed summary does,
  // only fades in as Compacted. One already running or finished when the history loads shows without an entrance.
  const initial = createCompactionEntranceState({ ageMs: Date.now() - props.created, running: props.running })
  const [entrance, setEntrance] = createSignal(initial.state)
  const enter = createMemo(() => selectCompactionEnter(entrance()))
  let graceTimer: ReturnType<typeof setTimeout> | undefined

  const runEntrance = (effect: CompactionEntranceEffect) => {
    clearTimeout(graceTimer)
    graceTimer = undefined

    if (effect.type === "schedule-grace")
      graceTimer = setTimeout(() => dispatchEntrance(GRACE_ELAPSED_EVENT), effect.delayMs)
  }

  const dispatchEntrance = (event: CompactionEntranceEvent) => {
    const result = transitionCompactionEntrance(untrack(entrance), event)
    setEntrance(result.state)
    result.effects.forEach(runEntrance)
  }

  initial.effects.forEach(runEntrance)
  createEffect(() => dispatchEntrance({ type: "running.changed", running: props.running }))
  onCleanup(() => dispatchEntrance(DISPOSED_COMPACTION_ENTRANCE_EVENT))

  const expandable = () => !props.running && !!props.summary.trim()

  const label = createMemo(() =>
    splitEnding(i18n.t("ui.messagePart.compaction.running"), i18n.t("ui.messagePart.compaction.done")),
  )

  return (
    <div data-component="session-compaction-message" data-quiet="" data-enter={enter()}>
      <div class="py-2">
        <button
          type="button"
          data-slot="session-compaction-divider"
          data-state={props.running ? "running" : "done"}
          class="flex h-8 w-full items-center gap-3 text-v2-text-text-faint"
          disabled={!expandable()}
          aria-busy={props.running}
          aria-expanded={expandable() ? open() : undefined}
          aria-controls={expandable() && open() ? `${props.id}-summary` : undefined}
          aria-label={props.running ? label().running : label().done}
          onClick={() => setOpen((value) => !value)}
        >
          <span data-slot="session-compaction-line" data-side="start" class="h-px min-w-0 flex-1">
            <span data-slot="session-compaction-light" />
          </span>
          <span
            data-slot="session-compaction-label"
            class="relative flex shrink-0 whitespace-pre text-[13px] font-[440] leading-text-compact tracking-[-0.04px]"
          >
            <span>{label().stem}</span>
            <span data-slot="session-compaction-ending" class="grid justify-items-start">
              <span data-slot="session-compaction-running">{label().ending.running}</span>
              <span data-slot="session-compaction-done">{label().ending.done}</span>
            </span>
            <span data-slot="session-compaction-glint" aria-hidden="true">
              <span data-slot="session-compaction-glint-stem">{label().stem}</span>
              <span data-slot="session-compaction-glint-ending">{label().ending.running}</span>
            </span>
          </span>
          <span data-slot="session-compaction-line" data-side="end" class="h-px min-w-0 flex-1">
            <span data-slot="session-compaction-light" />
          </span>
        </button>
      </div>
      <Show when={expandable() && open()}>
        <div id={`${props.id}-summary`} data-slot="session-compaction-summary">
          <div data-component="text-part" data-timeline-part-id={props.id}>
            <div data-slot="text-part-body">
              <PacedMarkdown text={props.summary} cacheKey={props.id} streaming={false} />
            </div>
          </div>
          <Show when={props.usage}>
            <div class="mt-2 text-[13px] leading-text-compact text-v2-text-text-faint tabular-nums">{props.usage}</div>
          </Show>
        </div>
      </Show>
    </div>
  )
}

/**
 * Splits Compacting and Compacted at their shared stem, so only the ending changes when the compaction ends. It splits
 * between whole characters as they are read, so a vowel sign stays with its consonant.
 */
function splitEnding(running: string, done: string) {
  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
  const chars = Array.from(graphemes.segment(running), (part) => part.segment)
  const others = Array.from(graphemes.segment(done), (part) => part.segment)
  const at = chars.findIndex((char, index) => char !== others[index])
  const stem = chars.slice(0, at === -1 ? chars.length : at).join("")

  return { running, done, stem, ending: { running: running.slice(stem.length), done: done.slice(stem.length) } }
}

export function AssistantTextContent(props: {
  id: string
  text: string
  message: SessionMessageAssistant
  showCopy: boolean
  keepCopyVisible?: boolean
  turnDurationMs?: number | null
  turnTokensPerSecond?: number
  /** The finished turn's web searches and fetches, shown as a chip in its footer. */
  sources?: TurnSources
  onOpenSources?: () => void
  /** The media files the finished turn named, shown as a gallery above its footer. */
  media?: TurnMediaFiles
}) {
  const data = useData()
  const i18n = useI18n()
  const sourcesHost = useSources()
  const numfmt = createMemo(() => new Intl.NumberFormat(i18n.locale()))
  // A footer that arrives after the reply rendered belongs to a turn that just finished, so its chip fades in.
  let rendered = false
  onMount(() => (rendered = true))
  const sources = () => (props.showCopy && sourcesHost?.enabled ? props.sources : undefined)

  const interrupted = () => isInterruptedError(props.message.error)

  const labels = createMemo<MetaItem[]>(() => {
    const agent = agentLabel(props.message.agent, data.agents)

    return [...(agent ? [{ label: agent }] : []), ...modelItems(data, props.message.model)]
  })

  const duration = createMemo(() => {
    const completed = props.message.time.completed

    const ms =
      props.turnDurationMs === null
        ? -1
        : props.turnDurationMs !== undefined
          ? props.turnDurationMs
          : completed !== undefined
            ? completed - props.message.time.created
            : -1

    if (!(ms >= 0)) return ""
    const total = Math.round(ms / 1000)

    if (total < 60) return i18n.t("ui.message.duration.seconds", { count: numfmt().format(total) })

    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt().format(Math.floor(total / 60)),
      seconds: numfmt().format(total % 60),
    })
  })

  const sentAt = createMemo(() => {
    const at = props.message.time.completed ?? props.message.time.created

    return Number.isFinite(at) ? at : undefined
  })

  const meta = createMemo<MetaItem[]>(() => {
    const dur = duration()
    const at = sentAt()

    return [
      ...labels(),
      ...(dur
        ? [
            {
              label: dur,
              tooltip: at !== undefined ? () => <SentTimeTooltip timestamp={at} /> : undefined,
            },
          ]
        : []),
      ...(interrupted() ? [{ label: i18n.t("ui.message.interrupted") }] : []),
    ]
  })

  const speed = createMemo(() => {
    if (props.turnTokensPerSecond === undefined) return undefined

    return i18n.t("ui.message.tokensPerSecond", {
      value: new Intl.NumberFormat(i18n.locale(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(props.turnTokensPerSecond),
    })
  })

  const copy = createCopyFeedback()

  return (
    <Show when={props.text}>
      <div data-component="text-part" data-timeline-part-id={props.id}>
        <div data-slot="text-part-body">
          <PacedMarkdown
            text={props.text}
            cacheKey={props.id}
            streaming={props.message.time.completed === undefined}
            media
          />
        </div>
        <Show when={props.showCopy && props.media?.paths.length ? props.media : undefined}>
          {(media) => <TurnMediaGallery media={media()} />}
        </Show>
        <Show when={sources()} fallback={<Show when={props.showCopy}>{copyFooter()}</Show>}>
          {(value) => (
            <div data-slot="text-part-footer">
              <SourcesChip
                sources={value()}
                icons={sourcesHost?.icons ?? "letters"}
                appear={rendered}
                onOpen={() => props.onOpenSources?.()}
              />
              {copyFooter()}
            </div>
          )}
        </Show>
      </div>
    </Show>
  )

  function copyFooter() {
    return (
      <div data-slot="text-part-copy-wrapper" data-keep-copy-visible={props.keepCopyVisible ? "" : undefined}>
        <MessageActionButton
          copied={copy.copied()}
          size="small"
          label={copy.copied() ? i18n.t("ui.message.copied") : i18n.t("ui.message.copyResponse")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => copy.copy(props.text)}
          aria-label={copy.copied() ? i18n.t("ui.message.copied") : i18n.t("ui.message.copyResponse")}
        />
        <Show when={meta().length > 0}>
          <span data-slot="text-part-meta">
            <MetaItems items={meta()} slot="text-part" />
            <Show when={speed()}>
              {(label) => (
                <span data-slot="text-part-meta-speed">
                  <span aria-hidden="true">{"\u00B7"}</span>
                  <span dir="auto">{label()}</span>
                </span>
              )}
            </Show>
          </span>
        </Show>
      </div>
    )
  }
}

export function AssistantReasoningContent(props: {
  id: string
  content: SessionMessageAssistantReasoning
  /** Finished thoughts that follow this one with nothing between, shown and timed with it. */
  more?: { id: string; content: SessionMessageAssistantReasoning }[]
  streaming: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onContentRendered?: () => void
}) {
  const i18n = useI18n()
  const heading = createMemo(() => (props.streaming ? reasoningHeading(props.content.text) : ""))

  const parts = createMemo(() => [{ id: props.id, content: props.content }, ...(props.more ?? [])])

  const duration = createMemo(() => {
    const times = parts().flatMap((part) => {
      const time = part.content.time

      return time?.completed === undefined ? [] : [Math.max(0, time.completed - time.created)]
    })

    if (times.length < parts().length) return undefined
    const total = Math.round(times.reduce((sum, time) => sum + time, 0) / 1000)
    const numfmt = new Intl.NumberFormat(i18n.locale())

    if (total < 60) return i18n.t("ui.message.duration.seconds", { count: numfmt.format(total) })

    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60),
    })
  })

  return (
    <div
      data-component="reasoning-part"
      data-timeline-part-id={props.more?.length ? undefined : props.id}
      data-timeline-part-ids={
        props.more?.length
          ? parts()
              .map((part) => part.id)
              .join(",")
          : undefined
      }
    >
      <BasicTool
        icon="mcp"
        status={props.streaming ? "running" : "completed"}
        compact
        hasContent
        allowOpenWhilePending
        hideDetails={parts().every((part) => !part.content.text.trim())}
        open={props.open}
        defaultOpen={props.defaultOpen}
        onOpenChange={(value) => {
          props.onOpenChange?.(value)
          props.onContentRendered?.()
        }}
        trigger={(open) => (
          <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer
                  text={i18n.t(props.streaming ? "ui.sessionTurn.status.thinking" : "ui.message.thought")}
                  active={props.streaming}
                />
              </span>
              <Show
                when={props.streaming && !open()}
                fallback={
                  <Show when={!props.streaming && duration()}>
                    {(value) => <span data-slot="basic-tool-tool-subtitle">{value()}</span>}
                  </Show>
                }
              >
                <span data-slot="basic-tool-tool-subtitle">
                  <TextReveal text={heading()} />
                </span>
              </Show>
            </div>
          </div>
        )}
      >
        <Show
          when={props.more?.length}
          fallback={<PacedMarkdown text={props.content.text} cacheKey={props.id} streaming={props.streaming} />}
        >
          <div data-slot="reasoning-part-run">
            <Index each={parts()}>
              {(part) => (
                <Show when={part().content.text.trim()}>
                  <div data-timeline-part-id={part().id}>
                    <PacedMarkdown text={part().content.text} cacheKey={part().id} streaming={false} />
                  </div>
                </Show>
              )}
            </Index>
          </div>
        </Show>
      </BasicTool>
    </div>
  )
}
