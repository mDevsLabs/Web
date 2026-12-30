// Vues des outils et des appels exécutés dans la session.
import { DialogImagePreview } from "../../component/dialog-image-preview"
import { createMediaSource } from "../../component/media-source"
import { RetryProvider } from "../../component/retry-provider"
import { Spinner } from "../../component/spinner"
import { useRichMedia } from "../../config/flag"
import { useClient } from "../../context/client"
import { useData } from "../../context/data"
import { useLocal } from "../../context/local"
import { usePathFormatter } from "../../context/path-format"
import { useRoute } from "../../context/route"
import { useTheme, useThemes } from "../../context/theme"
import { SplitBorder } from "../../ui/border"
import { useDialog } from "../../ui/dialog"
import { FilePath } from "../../ui/file-path"
import { collapseShellOutput } from "../../util/collapse-tool-output"
import { filetype } from "../../util/filetype"
import { Locale } from "../../util/locale"
import { stringWidth } from "../../util/string-width"
import { finiteNumber, primitiveInputSummary, toolDisplayContent, toolDisplayMetadata } from "../../util/tool-display"
import { Edit, Execute, ApplyPatch, TodoWrite, Question, Skill, Diagnostics } from "./execute"
import { inPart } from "./gallery"
import { type ToolRef } from "./group-view"
import { INLINE_TOOL_ICON_WIDTH, InlineToolRow, SessionMedia, toolDisplay } from "./message-parts"
import { stringValue } from "./parse"
import { use } from "./render-context"
import { mediaHashFromUri, type SessionMessageAssistantTool, type ModelInfo } from "@mdevs/mai-client"
import { TextBoundary } from "@mdevs/mai-util/text-boundary"
import { RGBA, MouseEvent } from "@opentui/core"
import { useRenderer, type JSX } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, Match, onCleanup, Show, Switch } from "solid-js"
import stripAnsi from "strip-ansi"

// Pending messages moved to individual tool pending functions

export function ToolPart(props: { part: SessionMessageAssistantTool; messageID: string; images?: boolean }) {
  const display = createMemo(() => toolDisplay(props.part.name))

  const toolprops = {
    get metadata() {
      return toolDisplayMetadata(props.part.state)
    },
    get input() {
      return typeof props.part.state.input === "string" ? {} : props.part.state.input
    },
    get output() {
      if (props.part.state.status === "streaming") return undefined
      return toolDisplayContent(props.part.state)
        .flatMap((content) => (content.type === "text" ? [content.text] : [content.name ?? content.uri]))
        .join("\n")
    },
    get tool() {
      return props.part.name
    },
    get part() {
      return props.part
    },
  }

  const content = (
    <Switch>
      <Match when={display() === "shell"}>
        <Shell {...toolprops} />
      </Match>
      <Match when={display() === "glob"}>
        <Glob {...toolprops} />
      </Match>
      <Match when={display() === "read"}>
        <Read {...toolprops} />
      </Match>
      <Match when={display() === "grep"}>
        <Grep {...toolprops} />
      </Match>
      <Match when={display() === "webfetch"}>
        <WebFetch {...toolprops} />
      </Match>
      <Match when={display() === "websearch"}>
        <WebSearch {...toolprops} />
      </Match>
      <Match when={display() === "write"}>
        <Write {...toolprops} />
      </Match>
      <Match when={display() === "edit"}>
        <Edit {...toolprops} />
      </Match>
      <Match when={display() === "subagent"}>
        <Subagent {...toolprops} />
      </Match>
      <Match when={display() === "execute"}>
        <Execute {...toolprops} />
      </Match>
      <Match when={display() === "patch"}>
        <ApplyPatch {...toolprops} />
      </Match>
      <Match when={display() === "todowrite"}>
        <TodoWrite {...toolprops} />
      </Match>
      <Match when={display() === "question"}>
        <Question {...toolprops} />
      </Match>
      <Match when={display() === "skill"}>
        <Skill {...toolprops} />
      </Match>
      <Match when={true}>
        <GenericTool {...toolprops} />
      </Match>
    </Switch>
  )
  return [
    content,
    <Show when={props.images !== false}>
      <ToolImages tools={[{ messageID: props.messageID, part: props.part }]} />
    </Show>,
  ]
}

export function ToolImages(props: { tools: readonly ToolRef[] }) {
  const richMedia = useRichMedia()
  const images = createMemo(() => props.tools.flatMap((tool) => inlineToolImages(tool.part)))
  return (
    <Show when={richMedia()} fallback={<SessionImages images={images()} />}>
      <SessionMedia
        match={(item) => props.tools.some((tool) => inPart(tool.messageID, `tool:${tool.part.id}`)(item))}
      />
    </Show>
  )
}

export function SessionImages(props: { images: readonly { uri: string }[]; paddingLeft?: number }) {
  const ctx = use()
  const dialog = useDialog()
  const images = createMemo(() => (ctx.config.session?.image_preview ? props.images : []))
  const height = createMemo(() => Math.max(4, Math.min(8, Math.floor(ctx.terminal.height / 4))))
  const visible = createMemo(() => images().slice(0, 3))

  return (
    <Show when={visible().length > 0}>
      <box
        flexDirection="row"
        flexShrink={0}
        paddingTop={1}
        paddingLeft={props.paddingLeft ?? 3}
        paddingRight={2}
        paddingBottom={1}
        gap={1}
      >
        <For each={visible()}>
          {(image, index) => {
            const media = createMediaSource(() => image.uri)
            return (
              <box
                width={height() * 2}
                height={height()}
                flexBasis={height() * 2}
                flexShrink={1}
                alignItems="center"
                justifyContent="center"
                onMouseUp={(event: MouseEvent) => {
                  if (event.button !== 0) return
                  event.stopPropagation()
                  dialog.replace(() => <DialogImagePreview images={images()} initial={index()} />)
                }}
              >
                <Show when={!media.failed()} fallback={<text>Aucun aperçu</text>}>
                  <image
                    source={media.source()}
                    fit="cover"
                    protocol="auto"
                    width="100%"
                    height="100%"
                    onError={media.onError}
                  />
                </Show>
              </box>
            )
          }}
        </For>
        <Show when={images().length > visible().length}>
          <box width={8} height={height()} flexShrink={1} alignItems="center" justifyContent="center">
            <text wrapMode="none" truncate>
              +{images().length - visible().length} more
            </text>
          </box>
        </Show>
      </box>
    </Show>
  )
}

function inlineToolImages(part: SessionMessageAssistantTool) {
  return toolDisplayContent(part.state).flatMap((content) =>
    content.type === "file" &&
    content.mime.startsWith("image/") &&
    // An emptied `data:` URI is a payload the store dropped while previews were off.
    ((content.uri.startsWith("data:image/") && !content.uri.endsWith(",")) || mediaHashFromUri(content.uri))
      ? [{ uri: content.uri }]
      : [],
  )
}

export type ToolProps = {
  input: Record<string, unknown>
  metadata: Record<string, unknown>
  tool: string
  output?: string
  part: SessionMessageAssistantTool
}
function GenericTool(props: ToolProps) {
  const theme = useTheme()
  const output = createMemo(() => stripAnsi(props.output?.trim() ?? ""))
  const input = createMemo(() => Object.entries(props.input))
  const [expanded, setExpanded] = createSignal(false)
  const expandable = createMemo(() => input().length > 0 || output().length > 0)
  const loading = createMemo(() => props.part.state.status === "streaming" || props.part.state.status === "running")

  return (
    <>
      <InlineTool
        icon={props.part.state.status === "error" ? "✗" : "✓"}
        complete={props.part.state.status === "completed"}
        pending={props.tool}
        spinner={loading()}
        part={props.part}
        onClick={expandable() ? () => setExpanded((value) => !value) : undefined}
      >
        {genericToolSummary(props.tool, props.input)}
      </InlineTool>
      <Show when={expanded()}>
        <box paddingLeft={3 + INLINE_TOOL_ICON_WIDTH}>
          <For each={input()}>
            {([key, value]) => (
              <box flexDirection="row">
                <text flexShrink={0} fg={theme.text.muted}>
                  {key}:{" "}
                </text>
                <text flexGrow={1} wrapMode="word" fg={theme.text.base}>
                  {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
                </text>
              </box>
            )}
          </For>
          <Show when={output()}>
            {(value) => (
              <box flexDirection="row">
                <text flexShrink={0} fg={theme.text.muted}>
                  output:{" "}
                </text>
                <text flexGrow={1} fg={theme.text.base} wrapMode="word">
                  {value()}
                </text>
              </box>
            )}
          </Show>
        </box>
      </Show>
    </>
  )
}

export function genericToolSummary(tool: string, input: Record<string, unknown>) {
  const args = primitiveInputSummary(input).replace(/\s+/g, " ")
  return `${tool}${args ? ` ${args}` : ""}`
}

function useToolPermission(part: () => SessionMessageAssistantTool | undefined) {
  const ctx = use()
  const data = useData()
  const local = useLocal()
  return createMemo(() => {
    const request = data.session.permission
      .list(ctx.sessionID)
      ?.find((item) => local.permission.mode !== "autoaccept" || item.metadata?.required === true)
    return request?.source?.type === "tool" && request.source.id === part()?.id
  })
}

export function InlineTool(props: {
  icon: string
  color?: RGBA
  complete: unknown
  pending: string
  spinner?: boolean
  running?: boolean
  status?: JSX.Element
  children: JSX.Element
  part: SessionMessageAssistantTool
  onClick?: () => void
  onErrorClick?: () => void
}) {
  const theme = useTheme()
  const renderer = useRenderer()
  const [hover, setHover] = createSignal(false)
  const [errorExpanded, setErrorExpanded] = createSignal(false)
  const permission = useToolPermission(() => props.part)

  const error = createMemo(() =>
    !props.running && props.part.state.status === "error" ? stripAnsi(props.part.state.error.message) : undefined,
  )

  const denied = createMemo(
    () =>
      error()?.includes("QuestionRejectedError") ||
      error()?.includes("rejected permission") ||
      error()?.includes("specified a rule") ||
      error()?.includes("user dismissed"),
  )

  const failed = createMemo(() => Boolean(error() && !denied()))
  const clickable = createMemo(() => Boolean(props.onClick || failed()))
  const fg = createMemo(() => {
    if (props.color) return props.color
    if (permission()) return theme.text.feedback.warning.base
    if (failed()) return theme.text.feedback.error.base
    if (hover() && props.onClick) return theme.text.base
    return theme.text.muted
  })

  return (
    <InlineToolRow
      icon={props.icon}
      color={fg()}
      errorColor={theme.text.feedback.error.base}
      failed={failed()}
      denied={Boolean(denied())}
      error={error()}
      errorExpanded={errorExpanded()}
      complete={props.complete}
      pending={props.pending}
      spinner={props.spinner}
      status={props.status}
      onMouseOver={() => clickable() && setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={() => {
        if (renderer.getSelection()?.getSelectedText()) return
        if (failed()) {
          if (props.onErrorClick) return props.onErrorClick()
          setErrorExpanded((value) => !value)
          return
        }
        props.onClick?.()
      }}
    >
      {props.children}
    </InlineToolRow>
  )
}

function StatusBadge(props: { children: string; raised?: boolean }) {
  const theme = useTheme()
  const background = () => (props.raised ? theme.background.raised.base : theme.background.base)
  return (
    <text flexShrink={0} bg={theme.decrease(background())} fg={theme.text.muted}>
      {" "}
      {props.children}{" "}
    </text>
  )
}

type BlockToolProps = {
  title?: string
  path?: { label: string; value: string }
  headerColor?: RGBA
  children?: JSX.Element
  onClick?: () => void
  part?: SessionMessageAssistantTool
  spinner?: boolean
  error?: string
  errorColor?: RGBA
}

export function BlockTool(props: BlockToolProps) {
  const theme = useTheme()
  const background = () => theme.background.raised.base
  const ctx = use()
  const renderer = useRenderer()
  const [hover, setHover] = createSignal(false)
  const error = createMemo(() =>
    stripAnsi(props.error ?? (props.part?.state.status === "error" ? props.part.state.error.message : "")),
  )
  const permission = useToolPermission(() => props.part)
  return (
    <box
      border={["left"]}
      flexShrink={0}
      paddingTop={1}
      paddingBottom={1}
      paddingLeft={2}
      paddingRight={2}
      gap={1}
      backgroundColor={hover() ? theme.decrease(background()) : background()}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={theme.background.base}
      onMouseOver={() => props.onClick && setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={() => {
        if (renderer.getSelection()?.getSelectedText()) return
        props.onClick?.()
      }}
    >
      <Show
        when={props.path}
        fallback={
          <Show when={props.title}>
            {(title) => (
              <Show
                when={props.spinner}
                fallback={
                  <text fg={permission() ? theme.text.feedback.warning.base : (props.headerColor ?? theme.text.muted)}>
                    {title()}
                  </text>
                }
              >
                <Spinner color={permission() ? theme.text.feedback.warning.base : theme.text.muted}>
                  {title().replace(/^# /, "")}
                </Spinner>
              </Show>
            )}
          </Show>
        }
      >
        {(path) => (
          <box flexDirection="row" gap={1} minWidth={0}>
            <Show
              when={props.spinner}
              fallback={
                <text
                  flexShrink={0}
                  fg={permission() ? theme.text.feedback.warning.base : (props.headerColor ?? theme.text.muted)}
                >
                  {path().label}
                </text>
              }
            >
              <Spinner color={permission() ? theme.text.feedback.warning.base : theme.text.muted}>
                {path().label.replace(/^# /, "")}
              </Spinner>
            </Show>
            <FilePath
              value={path().value}
              maxWidth={Math.max(2, ctx.width - 6 - stringWidth(path().label) - (props.spinner ? 2 : 0))}
              fg={permission() ? theme.text.feedback.warning.base : (props.headerColor ?? theme.text.muted)}
            />
          </box>
        )}
      </Show>
      {props.children}
      <Show when={error()}>
        <text fg={props.errorColor ?? theme.text.feedback.error.base}>{error()}</text>
      </Show>
    </box>
  )
}

const SHELL_DISPLAY_LIMIT = 1024 * 1024

function Shell(props: ToolProps) {
  const stopped = createMemo(() => stoppedShell(props.part, props.metadata))
  return (
    <ShellDisplay
      part={props.part}
      shellID={stringValue(props.metadata.shellID)}
      command={stringValue(props.input.command)}
      workdir={stringValue(props.input.workdir)}
      status={props.part.state.status}
      background={props.part.state.status === "completed" && props.metadata.status === "running"}
      output={stopped()?.output ?? (stringValue(props.metadata.shellID) ? undefined : props.output)}
      error={stopped()?.notice}
    />
  )
}

// A call the user stopped fails with its output followed by a notice, which its metadata names. Its output shows like
// a finished call's and only the notice as the error. A plugin that rewrote the error gets it shown as is.
function stoppedShell(part: SessionMessageAssistantTool, metadata: Record<string, unknown>) {
  if (part.state.status !== "error" || metadata.interrupted !== true) return
  const notice = stringValue(metadata.notice)
  const message = part.state.error.message
  if (!notice || !message.endsWith(notice)) return
  return { output: message.slice(0, -notice.length).replace(/\n+$/, ""), notice }
}

export function ShellDisplay(props: {
  part?: SessionMessageAssistantTool
  shellID?: string
  command?: string
  workdir?: string
  status: SessionMessageAssistantTool["state"]["status"]
  background?: boolean
  output?: string
  error?: string
}) {
  const theme = useTheme()
  const ctx = use()
  const client = useClient()
  const data = useData()
  const pathFormatter = usePathFormatter()
  // A Session can move while its shell is still running in the original Location.
  const location = data.shell.get(props.shellID ?? "")?.location ?? data.session.get(ctx.sessionID)?.location
  const permission = useToolPermission(() => props.part)
  const color = createMemo(() => (permission() ? theme.text.feedback.warning.base : theme.text.base))
  const backgroundRunning = createMemo(() => {
    const id = props.shellID
    return Boolean(id && data.shell.get(id))
  })
  const isRunning = createMemo(() => props.status === "running" || backgroundRunning())
  const workdir = createMemo(() => pathFormatter.format(props.workdir))
  const [expanded, setExpanded] = createSignal(false)
  const [backgroundOutput, setBackgroundOutput] = createSignal("")
  const [outputTruncated, setOutputTruncated] = createSignal(false)
  let loading = false
  let drainRequested = false
  let cursor = 0
  let wasRunning = false
  const loadBackgroundOutput = async (drain = false) => {
    if (props.status === "completed" && props.output !== undefined) return
    const id = props.shellID
    if (!id) return
    if (loading) {
      if (drain) drainRequested = true
      return
    }
    loading = true
    do {
      const response = await client.api.shell
        .output({
          id,
          cursor,
          limit: SHELL_DISPLAY_LIMIT,
          location: location ? { directory: location.directory } : undefined,
        })
        .catch(() => undefined)
      if (!response) break
      if (response.data.output)
        setBackgroundOutput((output) => {
          const next = stripAnsi(output + response.data.output)
          if (next.length <= SHELL_DISPLAY_LIMIT) return next
          setOutputTruncated(true)
          return TextBoundary.tail(next, SHELL_DISPLAY_LIMIT)
        })
      if (response.data.cursor <= cursor) break
      cursor = response.data.cursor
      if (!drain || cursor >= response.data.size) break
      const tail = Math.max(cursor, response.data.size - SHELL_DISPLAY_LIMIT)
      if (tail > cursor) {
        cursor = tail
        setOutputTruncated(true)
      }
    } while (true)
    loading = false
    if (drainRequested) {
      drainRequested = false
      void loadBackgroundOutput(true)
    }
  }
  createEffect(() => {
    const running = backgroundRunning()
    if (!running) {
      if (wasRunning) void loadBackgroundOutput(true)
      wasRunning = false
      return
    }
    wasRunning = true
    if (props.background && !expanded()) return
    void loadBackgroundOutput()
    const interval = setInterval(() => void loadBackgroundOutput(), 1_000)
    onCleanup(() => clearInterval(interval))
  })
  const output = createMemo(() => {
    if (props.status === "streaming") return ""
    if (props.shellID) {
      if (props.background && !expanded()) return ""
      if (props.status === "completed" && props.output !== undefined) return stripAnsi(props.output.trim())
      const text = stripAnsi((backgroundOutput() || props.output || "").trim())
      return outputTruncated() ? `[earlier output omitted]\n${text}` : text
    }
    return stripAnsi(props.output?.trim() ?? "")
  })
  const maxLines = 10
  const maxChars = createMemo(() => maxLines * Math.max(20, ctx.width - 8 - (isRunning() ? 2 : 0)))
  const prefix = createMemo(() => (workdir() && workdir() !== "." ? `cd ${workdir()} && ` : ""))
  const input = createMemo(() => (props.command ? `${isRunning() ? "" : "$ "}${prefix()}${props.command}` : ""))
  const collapsed = createMemo(() => collapseShellOutput(input(), output(), maxLines, maxChars()))
  const limitedInput = createMemo(() => (expanded() ? input() : collapsed().input))
  const limitedOutput = createMemo(() => (expanded() ? output() : collapsed().output))
  const expandable = createMemo(() => Boolean(props.shellID) || collapsed().overflow)
  const toggle = () => {
    const next = !expanded()
    setExpanded(next)
    if (next) void loadBackgroundOutput(!backgroundRunning())
  }

  return (
    <BlockTool part={props.part} error={props.error} onClick={expandable() ? toggle : undefined}>
      <box gap={1}>
        <Show
          when={props.command}
          fallback={
            isRunning() || props.status === "streaming" ? (
              <Spinner color={color()}>Écriture de la commande…</Spinner>
            ) : (
              <text fg={theme.text.muted}>Écriture de la commande…</text>
            )
          }
        >
          <Show
            when={isRunning()}
            fallback={
              <text fg={theme.text.base} wrapMode={expanded() ? "word" : "char"} maxHeight={expanded() ? undefined : 2}>
                {limitedInput()}
              </text>
            }
          >
            <box flexDirection="row" gap={1}>
              <Spinner color={color()} />
              <text
                fg={color()}
                wrapMode={expanded() ? "word" : "char"}
                maxHeight={expanded() ? undefined : 2}
                flexGrow={1}
                minWidth={0}
              >
                {limitedInput()}
              </text>
            </box>
          </Show>
          <Show when={limitedOutput()}>
            <text fg={theme.text.muted}>{limitedOutput()}</text>
          </Show>
        </Show>
        <Show when={props.background}>
          <StatusBadge raised>Background</StatusBadge>
        </Show>
      </box>
    </BlockTool>
  )
}

function Write(props: ToolProps) {
  const theme = useTheme()
  const { currentSyntax: syntax } = useThemes()
  const pathFormatter = usePathFormatter()
  const code = createMemo(() => {
    return stringValue(props.input.content) ?? ""
  })

  return (
    <Switch>
      <Match when={props.part.state.status === "completed"}>
        <BlockTool
          path={{ label: "# Wrote", value: pathFormatter.format(stringValue(props.input.path)) }}
          part={props.part}
        >
          <line_number fg={theme.text.muted} minWidth={3} paddingRight={1}>
            <code
              conceal={false}
              fg={theme.text.base}
              filetype={filetype(stringValue(props.input.path))}
              syntaxStyle={syntax()}
              content={code()}
            />
          </line_number>
          <Diagnostics diagnostics={props.metadata.diagnostics} filePath={stringValue(props.input.path) ?? ""} />
        </BlockTool>
      </Match>
      <Match when={true}>
        <InlineTool icon="←" pending="Preparing write…" complete={stringValue(props.input.path)} part={props.part}>
          Write {pathFormatter.format(stringValue(props.input.path))}
        </InlineTool>
      </Match>
    </Switch>
  )
}

function Glob(props: ToolProps) {
  const pathFormatter = usePathFormatter()
  return (
    <InlineTool icon="✱" pending="Finding files…" complete={stringValue(props.input.pattern)} part={props.part}>
      Glob "{stringValue(props.input.pattern)}"{" "}
      <Show when={stringValue(props.input.path)}>in {pathFormatter.format(stringValue(props.input.path))} </Show>
      <Show when={finiteNumber(props.metadata.count)}>
        ({finiteNumber(props.metadata.count)} {finiteNumber(props.metadata.count) === 1 ? "match" : "matches"})
      </Show>
    </InlineTool>
  )
}

function Read(props: ToolProps) {
  const theme = useTheme()
  const pathFormatter = usePathFormatter()
  const isRunning = createMemo(() => props.part.state.status === "running")
  const loaded = createMemo(() => {
    if (props.part.state.status !== "completed") return []
    const value = props.metadata.loaded
    if (!value || !Array.isArray(value)) return []
    return value.filter((p): p is string => typeof p === "string")
  })
  return (
    <>
      <InlineTool
        icon="→"
        pending="Reading file…"
        complete={stringValue(props.input.path)}
        spinner={isRunning()}
        part={props.part}
      >
        Read {pathFormatter.format(stringValue(props.input.path))}
        <Show when={props.input.offset !== undefined || props.input.limit !== undefined}>
          :{finiteNumber(props.input.offset) || 1}-
          {props.input.limit
            ? (finiteNumber(props.input.offset) || 1) + (finiteNumber(props.input.limit) || 0) - 1
            : ""}
        </Show>
      </InlineTool>
      <For each={loaded()}>
        {(filepath) => (
          <box paddingLeft={3}>
            <text fg={theme.text.muted}>↳ Loaded {pathFormatter.format(filepath)}</text>
          </box>
        )}
      </For>
    </>
  )
}

function Grep(props: ToolProps) {
  const pathFormatter = usePathFormatter()
  return (
    <InlineTool icon="✱" pending="Searching content…" complete={stringValue(props.input.pattern)} part={props.part}>
      Grep "{stringValue(props.input.pattern)}"{" "}
      <Show when={stringValue(props.input.path)}>in {pathFormatter.format(stringValue(props.input.path))} </Show>
      <Show when={finiteNumber(props.metadata.matches)}>
        ({finiteNumber(props.metadata.matches)} {finiteNumber(props.metadata.matches) === 1 ? "match" : "matches"})
      </Show>
    </InlineTool>
  )
}

function WebFetch(props: ToolProps) {
  return (
    <InlineTool
      icon="%"
      pending="Récupération depuis le web…"
      complete={stringValue(props.input.url)}
      part={props.part}
    >
      WebFetch {stringValue(props.input.url)}
    </InlineTool>
  )
}

function WebSearch(props: ToolProps) {
  const ctx = use()
  const provider = createMemo(() => stringValue(props.metadata.provider))
  return (
    <InlineTool icon="◈" pending="Searching web…" complete={stringValue(props.input.query)} part={props.part}>
      <Show when={provider()} fallback="Web Search">
        {(value) => (
          <>
            Web Search via{" "}
            <RetryProvider
              value={{
                id: `${ctx.sessionID}:${props.part.time.created}:${props.part.id}`,
                provider: value(),
                running: props.part.state.status === "running",
              }}
              enabled={ctx.config.animations ?? true}
            />
          </>
        )}
      </Show>{" "}
      "{stringValue(props.input.query)}"
    </InlineTool>
  )
}

function Subagent(props: ToolProps) {
  const { navigate } = useRoute()
  const data = useData()
  const sessionID = createMemo(
    () =>
      stringValue(props.metadata.sessionID) ??
      stringValue(props.metadata.sessionId) ??
      // A failed continuation may name an unrelated session, such as the parent itself.
      (props.part.state.status === "error" ? undefined : stringValue(props.input.sessionID)),
  )
  const description = createMemo(() => stringValue(props.input.description))
  const continuation = createMemo(() => Boolean(stringValue(props.input.sessionID)))
  const model = createMemo(() => subagentModelLabel(stringValue(props.input.model), data.location.model.list()))
  const isRunning = createMemo(() => {
    const id = sessionID()
    return props.part.state.status === "running" || Boolean(id && data.session.status(id) === "running")
  })

  return (
    <InlineTool
      icon={isRunning() ? "│" : continuation() ? "↳" : props.part.state.status === "completed" ? "✓" : "│"}
      spinner={isRunning()}
      running={isRunning()}
      complete={description()}
      pending="Delegating…"
      part={props.part}
      onClick={() => {
        const id = sessionID()
        if (id) navigate({ type: "session", sessionID: id })
      }}
    >
      {`${continuation() ? "Continue subagent" : `${Locale.titlecase(stringValue(props.input.agent) ?? stringValue(props.input.subagent_type) ?? "General")} Subagent`} — ${description() ?? "Subagent"}${model() ? ` · ${model()}` : ""}`}
    </InlineTool>
  )
}

export function subagentModelLabel(
  value: string | undefined,
  models: readonly Pick<ModelInfo, "providerID" | "id" | "name">[] | undefined,
) {
  if (!value) return
  const [reference, variant] = value.split("#")
  const separator = reference.indexOf("/")
  const providerID = separator === -1 ? "" : reference.slice(0, separator)
  const modelID = separator === -1 ? reference : reference.slice(separator + 1)
  const name = models?.find((item) => item.providerID === providerID && item.id === modelID)?.name
  return `${name ?? reference}${variant ? ` (${variant})` : ""}`
}
