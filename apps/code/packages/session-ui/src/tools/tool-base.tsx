import { webSearchProviderLabel } from "./context-group-label"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { formatExecuteOutput } from "@mdevs/mai-util/execute-output"
import { createCopyFeedback } from "../components/copy"
import { LinkedText } from "../components/linked-text"
// Current Session tool presentation grouped by visual family.
import {
  Component,
  batch,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  onMount,
  Show,
  Switch,
  type JSX,
} from "solid-js"
import { Effect, Option, Schema } from "effect"
import { Dynamic } from "solid-js/web"
import { type SessionSummary, useData } from "../context"
import { type UiI18n, useI18n } from "@mdevs/mai-ui/context/i18n"
import { BasicTool, GenericTool } from "../components/basic-tool"
import { createDisclosure } from "../components/disclosure"
import { FileIcon } from "@mdevs/mai-ui/file-icon"
import { Icon } from "@mdevs/mai-ui/icon"
import { ToolErrorCard } from "../components/tool-error-card"
import { getDirectory, getFilename } from "@mdevs/mai-util/path"
import { changedFileDiff } from "../components/apply-patch-file"
import { animate } from "@kitlangton/solid-motion"
import type { FileDiffInfo, SessionMessageAssistantTool } from "@mdevs/mai-client/promise"
import { currentToolInput, currentToolMetadata } from "../message/current-tool-state"
import { relativizeProjectPath } from "./project-path"
import { stoppedShell } from "./run-machine"
import { ToolMcpApp } from "./mcp-app-view"
import { ToolResultImages, type ToolImage } from "./tool-result-images"
import { isCancelledSecretError, SecretRequestTool } from "./secret"

export function ShellSubmessage(props: { text: string; animate?: boolean }) {
  let widthRef: HTMLSpanElement | undefined
  let valueRef: HTMLSpanElement | undefined

  onMount(() => {
    if (!props.animate) return
    requestAnimationFrame(() => {
      if (widthRef) {
        animate(widthRef, { width: "auto" }, { type: "spring", visualDuration: 0.25, bounce: 0 })
      }

      if (valueRef) {
        valueRef.animate?.(
          { opacity: [0, 1], filter: ["blur(2px)", "blur(0px)"] },
          { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        )
        valueRef.style.opacity = "1"
        valueRef.style.filter = "blur(0px)"
      }
    })
  })

  return (
    <span data-component="shell-submessage" dir="ltr">
      <span ref={widthRef} data-slot="shell-submessage-width" style={{ width: props.animate ? "0px" : undefined }}>
        <span data-slot="basic-tool-tool-subtitle">
          <span
            ref={valueRef}
            data-slot="shell-submessage-value"
            style={props.animate ? { opacity: 0, filter: "blur(2px)" } : undefined}
          >
            {props.text}
          </span>
        </span>
      </span>
    </span>
  )
}

// Tool input and metadata are open records shared by every tool. Each field decodes on its own,
// so a malformed value drops only that field. Plugin tools are untyped at runtime, so a record that
// is not an object reads as empty instead of failing the render.
export function optional<S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) {
  const field = Schema.optional(schema)

  return Schema.catchDecoding<typeof field>(() => Effect.succeed(Option.none()))(field)
}

export const toolInput = Schema.decodeUnknownSync(
  Schema.Struct({
    path: optional(Schema.String),
    pattern: optional(Schema.String),
    include: optional(Schema.String),
    offset: optional(Schema.Number),
    limit: optional(Schema.Number),
    url: optional(Schema.String),
    query: optional(Schema.String),
    agent: optional(Schema.String),
    description: optional(Schema.String),
    command: optional(Schema.String),
    code: optional(Schema.String),
    oldString: optional(Schema.String),
    newString: optional(Schema.String),
    content: optional(Schema.String),
    id: optional(Schema.String),
    name: optional(Schema.String),
    questions: optional(Schema.Array(Schema.Unknown)),
  }).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some({})))),
)

export const toolMetadata = Schema.decodeUnknownSync(
  Schema.Struct({
    name: optional(Schema.String),
    provider: optional(Schema.String),
    sessionID: optional(Schema.String),
    command: optional(Schema.String),
    shellID: optional(Schema.String),
    status: optional(Schema.String),
    interrupted: optional(Schema.Boolean),
    notice: optional(Schema.String),
    count: optional(Schema.Finite),
    matches: optional(Schema.Finite),
    files: optional(Schema.Array(Schema.Unknown)),
    loaded: optional(Schema.Array(Schema.Unknown)),
    answers: optional(Schema.Array(Schema.Unknown)),
    diagnostics: optional(Schema.Record(Schema.String, Schema.Array(Schema.Unknown))),
  }).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some({})))),
)

export type ToolInput = ReturnType<typeof toolInput>

export type ToolMetadata = ReturnType<typeof toolMetadata>

export const decodeString = Schema.decodeUnknownOption(Schema.String)

export const decodeQuestion = Schema.decodeUnknownOption(Schema.Struct({ question: Schema.String }))

export const decodeAnswer = Schema.decodeUnknownOption(Schema.Array(Schema.String))

export const decodeDiagnostic = Schema.decodeUnknownOption(
  Schema.Struct({
    range: Schema.Struct({ start: Schema.Struct({ line: Schema.Number, character: Schema.Number }) }),
    message: Schema.String,
    severity: Schema.optional(Schema.Number),
  }),
)

export type Diagnostic = Option.Option.Value<ReturnType<typeof decodeDiagnostic>>

export function questions(input: ToolInput) {
  return (input.questions ?? []).flatMap((question) => Option.toArray(decodeQuestion(question)))
}

export function getDiagnostics(diagnosticsByFile: ToolMetadata["diagnostics"], filePath: string | undefined) {
  if (!filePath) return []

  return (diagnosticsByFile?.[filePath] ?? [])
    .flatMap((value) => Option.toArray(decodeDiagnostic(value)).filter((diagnostic) => diagnostic.severity === 1))
    .slice(0, 3)
}

export function DiagnosticsDisplay(props: { diagnostics: readonly Diagnostic[] }): JSX.Element {
  const i18n = useI18n()

  return (
    <Show when={props.diagnostics.length > 0}>
      <div data-component="diagnostics">
        <For each={props.diagnostics}>
          {(diagnostic) => (
            <div data-slot="diagnostic">
              <span data-slot="diagnostic-label">{i18n.t("ui.messagePart.diagnostic.error")}</span>
              <span data-slot="diagnostic-location">
                [{diagnostic.range.start.line + 1}:{diagnostic.range.start.character + 1}]
              </span>
              <span data-slot="diagnostic-message">{diagnostic.message}</span>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

export function displayDirectory(path: string | undefined) {
  const data = useData()

  return relativizeProjectPath(getDirectory(path), data.directory)
}

/** A folder a tool searched or listed, relative to the project; `/` for the project itself. */
export function displayFolder(path: string | undefined) {
  const data = useData()

  return relativizeProjectPath(path ?? "/", data.directory) || "/"
}

export function taskAgentName(raw: string | undefined, list?: readonly { name: string }[]) {
  if (!raw) return undefined
  const key = raw.toLowerCase()

  return (
    list?.find((entry) => entry.name === raw || entry.name.toLowerCase() === key)?.name ??
    `${raw[0].toUpperCase()}${raw.slice(1)}`
  )
}

export function readArgs(input: ToolInput) {
  return [
    ...(input.offset === undefined ? [] : [`offset=${input.offset}`]),
    ...(input.limit === undefined ? [] : [`limit=${input.limit}`]),
  ]
}

export function skillToolName(input: ToolInput, metadata: ToolMetadata) {
  return metadata.name ?? input.id ?? input.name
}

export function currentSkillName(tool: SessionMessageAssistantTool) {
  return skillToolName(toolInput(currentToolInput(tool)), toolMetadata(currentToolMetadata(tool)))
}

export function urls(text: string | undefined) {
  if (!text) return []

  return [
    ...new Set(Array.from(text.matchAll(/https?:\/\/[^\s<>"'`)\]]+/g), (item) => item[0].replace(/[),.;:!?]+$/g, ""))),
  ]
}

export function sessionLink(id: string | undefined, href?: (id: string) => string | undefined) {
  if (!id) return undefined

  return href?.(id)
}

export function taskSession(
  description: string | undefined,
  parentID: string | undefined,
  sessions: SessionSummary[] | undefined,
) {
  if (!parentID) return undefined

  return (sessions ?? [])
    .filter((session) => session.parentID === parentID && !session.time?.archived)
    .filter((session) => (description ? session.title?.startsWith(description) : true))
    .sort((a, b) => (b.time.created ?? 0) - (a.time.created ?? 0))[0]?.id
}

export function ExaOutput(props: { output?: string }) {
  const i18n = useI18n()
  const [showAll, setShowAll] = createSignal(false)
  let firstRevealedRef: HTMLAnchorElement | undefined
  const links = createMemo(() => urls(props.output))

  const visibleLinks = createMemo(() => {
    const all = links()

    if (showAll() || all.length <= 10) return all

    return all.slice(0, 10)
  })

  const remaining = createMemo(() => Math.max(0, links().length - 10))

  const expand = (event: MouseEvent) => {
    event.stopPropagation()
    setShowAll(true)
    requestAnimationFrame(() => {
      firstRevealedRef?.focus()
    })
  }

  return (
    <Show when={links().length > 0}>
      <div data-component="exa-tool-output">
        <div data-slot="exa-tool-links">
          <For each={visibleLinks()}>
            {(url, index) => (
              <a
                ref={(el) => {
                  if (index() === 10) firstRevealedRef = el
                }}
                data-slot="exa-tool-link"
                class="webfetch-link"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
              >
                <span data-slot="webfetch-link-text">{url}</span>
                <Icon name="outline-square-arrow" class="webfetch-link-icon" />
              </a>
            )}
          </For>
          <Show when={!showAll() && remaining() > 0}>
            <button type="button" data-slot="exa-tool-more" onClick={expand}>
              {i18n.plural("ui.common.moreCount", remaining())}
            </button>
          </Show>
        </div>
      </div>
    </Show>
  )
}

export { fileRuns, runDisclosureKey, type FileRun } from "./file-runs"

export function scrollParent(element: HTMLElement): HTMLElement | undefined {
  const parent = element.parentElement

  if (!parent) return

  if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent

  return scrollParent(parent)
}

export function isFileChangeTool(tool: SessionMessageAssistantTool) {
  return tool.state.status !== "error" && (tool.name === "edit" || tool.name === "write" || tool.name === "patch")
}

export function samePatchFile(a: FileDiffInfo, b: FileDiffInfo) {
  return (
    a === b ||
    (a.file === b.file &&
      a.patch === b.patch &&
      a.additions === b.additions &&
      a.deletions === b.deletions &&
      a.status === b.status)
  )
}

export function currentContextToolTrigger(tool: SessionMessageAssistantTool, i18n: ReturnType<typeof useI18n>) {
  const input = toolInput(currentToolInput(tool))
  const metadata = toolMetadata(currentToolMetadata(tool))
  const subtitle = displayFolder(input.path)

  const matches = (count: number | undefined) =>
    count ? i18n.plural("ui.messagePart.context.match", count) : undefined

  if (tool.name === "list") return { title: i18n.t("ui.tool.list"), subtitle, args: [], matches: undefined }

  if (tool.name === "glob")
    return {
      title: i18n.t("ui.tool.glob"),
      subtitle,
      args: input.pattern ? [`pattern=${input.pattern}`] : [],
      matches: matches(metadata.count),
    }

  return {
    title: i18n.t("ui.tool.grep"),
    subtitle,
    args: [
      ...(input.pattern ? [`pattern=${input.pattern}`] : []),
      ...(input.include ? [`include=${input.include}`] : []),
    ],
    matches: matches(metadata.matches),
  }
}

// SAFETY: tool input and metadata are open per-tool records. GenericTool shows arbitrary input keys, and
// renderers decode the fields they read with `toolInput` and `toolMetadata`.
export interface ToolProps {
  /** The call's part id, where the timeline passes it. */
  id?: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- see SAFETY above
  input: Record<string, unknown>
  error?: string
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- see SAFETY above
  metadata: Record<string, unknown>
  tool: string
  sessionID?: string
  output?: string
  status?: string
  hideDetails?: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  fileOpen?: (path: string) => boolean | undefined
  onFileOpenChange?: (path: string, open: boolean) => void
  deferContent?: boolean
  virtualizeDiff?: boolean
  onContentRendered?: () => void
  /** Paths the patch view lists, without change counts or diffs, instead of `metadata.files`. */
  pendingFiles?: readonly string[]
  forceOpen?: boolean
  locked?: boolean
  /** Rendered beside the trigger rather than inside it, so it can be its own button. Shown on hover or focus. */
  action?: JSX.Element
}

export type ToolComponent = Component<ToolProps>

export const state: Record<
  string,
  {
    name: string
    render?: ToolComponent
  }
> = {}

export function registerTool(input: { name: string; render?: ToolComponent }) {
  state[input.name] = input

  return input
}

export function getTool(name: string) {
  return state[name]?.render
}

export const ToolRegistry = {
  register: registerTool,
  render: getTool,
}

export function FileTool(props: ToolProps & { title: string; count: number; children?: JSX.Element }) {
  const i18n = useI18n()

  return (
    <BasicTool
      {...props}
      open
      onOpenChange={undefined}
      locked
      icon="code-lines"
      hasContent
      defer={false}
      rail={false}
      trigger={{
        title: props.title,
        subtitle: props.count > 0 ? `${props.count} ${i18n.plural("ui.common.file", props.count)}` : "",
      }}
    >
      {props.children}
    </BasicTool>
  )
}

export function FileAccordionGroup(props: { children: JSX.Element }) {
  return (
    <div
      data-component="accordion"
      data-scope="apply-patch"
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return

        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return

        if (!(event.target instanceof HTMLButtonElement) || event.target.dataset.slot !== "accordion-trigger") return

        if (event.target.closest('[data-component="accordion"]') !== event.currentTarget) return

        const triggers = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            ':scope > [data-slot="accordion-item"] > [data-slot="accordion-header"] > [data-slot="accordion-trigger"]',
          ),
        ]

        const index = triggers.indexOf(event.target)

        if (index < 0) return
        event.preventDefault()

        if (event.key === "Home") return triggers[0]?.focus()

        if (event.key === "End") return triggers.at(-1)?.focus()
        triggers[(index + (event.key === "ArrowDown" ? 1 : -1) + triggers.length) % triggers.length]?.focus()
      }}
    >
      {props.children}
    </div>
  )
}

export function FileAccordionItem(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  type?: string
  header: JSX.Element
  children: JSX.Element
}) {
  const id = createUniqueId()

  return (
    <div
      data-slot="accordion-item"
      data-type={props.type}
      data-expanded={props.open ? "" : undefined}
      data-closed={!props.open ? "" : undefined}
    >
      <h3
        data-slot="accordion-header"
        data-component="sticky-accordion-header"
        data-expanded={props.open ? "" : undefined}
        data-closed={!props.open ? "" : undefined}
      >
        <button
          type="button"
          id={`${id}-trigger`}
          data-slot="accordion-trigger"
          data-expanded={props.open ? "" : undefined}
          data-closed={!props.open ? "" : undefined}
          aria-expanded={props.open}
          aria-controls={props.open ? `${id}-content` : undefined}
          onClick={() => batch(() => props.onOpenChange(!props.open))}
        >
          {props.header}
        </button>
      </h3>
      <Show when={props.open}>
        <div
          id={`${id}-content`}
          role="region"
          aria-labelledby={`${id}-trigger`}
          data-slot="accordion-content"
          data-expanded=""
        >
          {props.children}
        </div>
      </Show>
    </div>
  )
}

export function ToolFileAccordion(props: {
  path: string
  actions?: JSX.Element
  children: JSX.Element
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  forceOpen?: boolean
  defer?: boolean
}) {
  const disclosure = createDisclosure({
    open: () => props.open,
    defaultOpen: () => props.defaultOpen ?? false,
    forceOpen: () => props.forceOpen ?? false,
    defer: () => props.defer ?? false,
    onOpenChange: (open) => props.onOpenChange?.(open),
  })

  return (
    <FileAccordionGroup>
      <FileAccordionItem
        open={disclosure.open()}
        onOpenChange={disclosure.setOpen}
        header={
          <div data-slot="apply-patch-trigger-content">
            <div data-slot="apply-patch-file-info">
              <FileIcon node={{ path: props.path, type: "file" }} />
              <div data-slot="apply-patch-file-name-container">
                <Show when={props.path.includes("/")}>
                  <span data-slot="apply-patch-directory">{`\u202A${displayDirectory(props.path)}\u202C`}</span>
                </Show>
                <span data-slot="apply-patch-filename">{getFilename(props.path)}</span>
              </div>
            </div>
            <div data-slot="apply-patch-trigger-actions">
              {props.actions}
              <Icon name="chevron-grabber-vertical" />
            </div>
          </div>
        }
      >
        <Show when={!props.defer || disclosure.mounted()}>{props.children}</Show>
      </FileAccordionItem>
    </FileAccordionGroup>
  )
}

export function ToolDisplay(
  props: ToolProps & {
    id: string
    error?: string
    /** Images the call returned. A group of calls shows its calls' images itself. */
    images?: readonly ToolImage[]
    /** Drawn inside a group, which shows the call's MCP App itself. */
    grouped?: boolean
  },
) {
  const data = useData()
  const i18n = useI18n()

  if (props.tool === "todowrite") return null
  const hideQuestion = () => props.tool === "question" && (props.status === "streaming" || props.status === "running")

  const taskId = createMemo(() => {
    if (props.tool !== "subagent") return undefined

    return toolMetadata(props.metadata).sessionID || undefined
  })

  const taskHref = createMemo(() => sessionLink(taskId(), data.sessionHref))

  const taskSubtitle = createMemo(() => {
    if (props.tool !== "subagent") return undefined

    return toolInput(props.input).description || taskId()
  })

  const errorSubtitle = createMemo(() => toolErrorSubtitle(props, i18n))
  const error = createMemo(() => toolDisplayError(props))
  const stopped = createMemo(() => stoppedShell({ ...props, metadata: toolMetadata(props.metadata) }))
  const render = createMemo(() => ToolRegistry.render(props.tool) ?? GenericTool)

  return (
    <Show when={!hideQuestion()}>
      <div data-component="tool-part-wrapper" data-timeline-part-id={props.id}>
        <Switch>
          <Match when={stopped()}>
            {(stopped) => (
              <>
                <Dynamic component={render()} {...props} output={stopped().output} />
                <ToolErrorCard tool={props.tool} error={stopped().notice} subtitle={errorSubtitle()} />
              </>
            )}
          </Match>
          <Match when={error()}>
            {(error) => {
              const cleaned = error().replace("Error: ", "")

              if (props.tool === "request_secret" && isCancelledSecretError(props.metadata, cleaned)) {
                return <SecretRequestTool {...props} />
              }

              if (props.tool === "question" && cleaned.includes("dismissed this question")) {
                return (
                  <div style="width: 100%; display: flex; justify-content: flex-end;">
                    <span class="text-13-regular text-v2-text-text-faint cursor-default">
                      {i18n.t("ui.messagePart.questions.dismissed")}
                    </span>
                  </div>
                )
              }

              return (
                <ToolErrorCard
                  tool={props.tool}
                  error={error()}
                  title={
                    props.tool === "websearch"
                      ? webSearchProviderLabel(toolMetadata(props.metadata).provider, i18n)
                      : undefined
                  }
                  defaultOpen={props.defaultOpen}
                  open={props.open}
                  onOpenChange={props.onOpenChange}
                  subtitle={taskSubtitle() ?? errorSubtitle()}
                  href={taskHref()}
                  onSubtitleClick={(event) => {
                    if (!data.navigateToSession) return

                    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                    const id = taskId()

                    if (!id) return
                    event.preventDefault()
                    data.navigateToSession(id)
                  }}
                />
              )
            }}
          </Match>
          <Match when={true}>
            <Dynamic component={render()} {...props} />
          </Match>
        </Switch>
        <Show when={!props.grouped}>
          <ToolMcpApp {...props} />
        </Show>
        <ToolResultImages images={props.images ?? []} onContentRendered={props.onContentRendered} />
      </div>
    </Show>
  )
}

// Each branch must stay in sync with its tool trigger's subtitle expression so
// failed rows read like their non-error counterparts ("Shell sleep 30").
export function toolErrorSubtitle(props: ToolProps, i18n: UiI18n) {
  const input = toolInput(props.input)
  const metadata = toolMetadata(props.metadata)

  if (props.tool === "shell") return input.command || metadata.command || undefined

  if (props.tool === "read" || props.tool === "edit" || props.tool === "write") return getFilename(input.path ?? "")

  if (props.tool === "list" || props.tool === "glob" || props.tool === "grep") return displayFolder(input.path)

  if (props.tool === "webfetch") return input.url || undefined

  if (props.tool === "websearch") return input.query || undefined

  if (props.tool === "skill") return skillToolName(input, metadata)

  if (props.tool === "patch") {
    const count = new Set((metadata.files ?? []).flatMap((file) => (changedFileDiff(file) ? [file.file] : []))).size

    if (count === 0) return undefined

    return `${count} ${i18n.plural("ui.common.file", count)}`
  }

  if (props.tool === "question") {
    const count = questions(input).length

    if (count === 0) return undefined

    return `${count} ${i18n.plural("ui.common.question", count)}`
  }

  return undefined
}

export function toolDisplayError(props: ToolProps & { error?: string }) {
  // Code Mode failures render inline in the execution's call list.
  if (props.tool === "execute") return undefined

  if (props.status === "error") return props.error

  return undefined
}

export function ConsoleOutput(props: { command?: string; output: string }) {
  const i18n = useI18n()

  return (
    <div data-component="bash-output" data-variant="shell" dir="ltr">
      <div
        data-slot="bash-scroll"
        data-scrollable
        tabIndex={-1}
        role="region"
        aria-label={i18n.t("ui.scrollView.ariaLabel")}
      >
        <Show when={props.command}>
          {(command) => (
            <div data-slot="bash-command">
              <ConsoleCopy text={command()} label={i18n.t("ui.message.copy")} />
              <pre data-slot="bash-pre">
                <code>{command()}</code>
              </pre>
            </div>
          )}
        </Show>
        <Show when={props.output}>
          {(output) => (
            <div data-slot="bash-result">
              <ConsoleCopy text={output()} label={i18n.t("ui.message.copyOutput")} />
              <pre data-slot="bash-pre">
                <code>
                  <LinkedText text={output()} />
                </code>
              </pre>
            </div>
          )}
        </Show>
      </div>
    </div>
  )
}

// The button sits beside its section's <pre>, not inside it, so selecting and copying text never picks it up.
export function ConsoleCopy(props: { text: string; label: string }) {
  const i18n = useI18n()
  const copy = createCopyFeedback()
  const label = () => (copy.copied() ? i18n.t("ui.message.copied") : props.label)

  return (
    <div data-slot="bash-copy">
      <Tooltip value={label()} placement="top" forceOpen={copy.copied() || undefined}>
        <IconButton
          icon={<Icon name={copy.copied() ? "check" : "copy"} />}
          size="normal"
          variant="ghost-muted"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => copy.copy(props.text)}
          aria-label={label()}
        />
      </Tooltip>
    </div>
  )
}

export function selectsRowText(row: HTMLElement) {
  const selection = window.getSelection()

  if (!selection || selection.isCollapsed) return false

  return row.contains(selection.anchorNode) || row.contains(selection.focusNode)
}

export function ExecuteOutputRow(props: { output: string; flat?: boolean }) {
  const i18n = useI18n()
  const [open, setOpen] = createSignal(false)
  const text = createMemo(() => formatExecuteOutput(props.output).text)

  const toggle = (event: { currentTarget: HTMLElement }) => {
    if (selectsRowText(event.currentTarget)) return
    setOpen((value) => !value)
  }

  return (
    <div data-slot="execute-tool-call-item">
      <div
        data-slot="execute-tool-call"
        data-kind="output"
        role="button"
        tabIndex={0}
        aria-expanded={open()}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          toggle(event)
        }}
      >
        <Show when={!props.flat}>
          <span data-slot="execute-tool-call-marker">
            <span data-slot="execute-tool-call-arrow">›</span>
          </span>
        </Show>
        <span data-slot="execute-tool-call-name">{i18n.t("ui.tool.execute.output")}</span>
        <span data-slot="execute-tool-call-args">
          {i18n.plural("ui.tool.execute.lines", text().split("\n").length)}
        </span>
      </div>
      <Show when={open()}>
        <div data-slot="execute-tool-output">
          <ConsoleOutput output={text()} />
        </div>
      </Show>
    </div>
  )
}
