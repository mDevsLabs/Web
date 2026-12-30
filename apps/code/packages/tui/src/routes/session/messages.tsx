// Vues des messages et des lignes de la session.
import { statusLabel } from "../../component/dialog-workspace-file-changes"
import { BACKGROUND_TOOL_HINT_DELAY } from "./constants"
import { clearRestoredSessionPrompt } from "../../component/prompt/draft-stash"
import { SPINNER_FRAMES } from "../../component/spinner"
import { UsageLimitNotice, useLimitNotice } from "../../component/usage"
import { useConfig } from "../../config"
import { useClient } from "../../context/client"
import { useData } from "../../context/data"
import { Keymap } from "../../context/keymap"
import { useLocal } from "../../context/local"
import { useRoute, useRouteData } from "../../context/route"
import { useTheme, useThemes } from "../../context/theme"
import { usePlugin } from "../../plugin/context"
import { SplitBorder } from "../../ui/border"
import { FilePath } from "../../ui/file-path"
import { useInlineMath } from "../../ui/inline-math"
import { useSessionLinks } from "../../ui/session-link"
import { useToast } from "../../ui/toast"
import { createDelayedPresence } from "../../util/delayed-presence"
import { errorMessage, formatSessionError } from "../../util/error"
import { Locale } from "../../util/locale"
import { switchLabel } from "../../util/model"
import { stringWidth } from "../../util/string-width"
import { canonicalToolName } from "../../util/tool-display"
import { useEntryAnchor } from "./anchor-view"
import { useFindHighlight } from "./find-view"
import { SessionGroupView } from "./group-view"
import { type SessionEntry } from "./grouping/session"
import { INLINE_TOOL_ICON_WIDTH, InlineToolRow, ReasoningPart, SessionMedia, TextPart } from "./message-parts"
import { UserMessage, ShellMessage, FreeLimitNotice, AssistantRetry } from "./notices"
import { stringValue } from "./parse"
import { use } from "./render-context"
import { cacheReuseDrop, resolvePart, sessionRowID, type CacheUsage, type PartRef, type SessionRow } from "./rows"
import { ToolImages, ToolPart } from "./tools"
import {
  type SessionMessageInfo,
  type SessionMessageAssistant,
  type SessionMessageAssistantReasoning,
  type SessionMessageAssistantText,
  type SessionMessageAssistantTool,
  type SessionMessageUser,
} from "@mdevs/mai-client"
import { SessionTurn } from "@mdevs/mai-util/session-turn"
import { BoxRenderable, TextAttributes } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js"

type SessionRowViewProps = {
  row: SessionRow
  message: (messageID: string) => SessionMessageInfo | undefined
  boundaryID?: string
}

export function SessionRowView(props: SessionRowViewProps) {
  const [target, setTarget] = createSignal<BoxRenderable>()
  useEntryAnchor({
    entry: () => (props.row.type === "group" ? undefined : props.row),
    node: target,
  })
  return (
    <box ref={setTarget} id={sessionRowID(props.row, props.boundaryID)} marginTop={1} flexShrink={0}>
      <Switch>
        <Match when={props.row.type === "group" ? props.row : undefined}>
          {(row) => (
            <SessionGroupView
              row={row()}
              message={props.message}
              entry={(entry, images) => <SessionEntryView row={entry} message={props.message} images={images} />}
              images={(tools) => <ToolImages tools={tools()} />}
            />
          )}
        </Match>
        <Match when={props.row.type !== "group" ? props.row : undefined}>
          {(row) => <SessionEntryView row={row()} message={props.message} />}
        </Match>
      </Switch>
    </box>
  )
}

function SessionEntryView(props: { row: SessionEntry; message: SessionRowViewProps["message"]; images?: boolean }) {
  return (
    <Switch>
      <Match when={props.row.type === "message" ? props.row : undefined}>
        {(row) => (
          <Show when={props.message(row().messageID)}>{(message) => <SessionMessageView message={message()} />}</Show>
        )}
      </Match>
      <Match when={props.row.type === "compaction-queued"}>
        <CompactionQueued />
      </Match>
      <Match when={props.row.type === "part" ? props.row : undefined}>
        {(row) => <SessionPartView partRef={row().ref} message={props.message} images={props.images} />}
      </Match>
      <Match when={props.row.type === "assistant-footer" ? props.row : undefined}>
        {(row) => (
          <Show when={props.message(row().messageID)}>
            {(message) => (
              <Show when={message().type === "assistant"}>
                <AssistantFooter message={message() as SessionMessageAssistant} />
              </Show>
            )}
          </Show>
        )}
      </Match>
      <Match when={props.row.type === "turn-usage" ? props.row : undefined}>
        {(row) => (
          <TurnTokenUsage messageIDs={row().messageIDs} previousCache={row().previousCache} message={props.message} />
        )}
      </Match>
    </Switch>
  )
}

function TurnTokenUsage(props: {
  messageIDs: string[]
  previousCache?: CacheUsage
  message: (messageID: string) => SessionMessageInfo | undefined
}) {
  const config = useConfig()
  const theme = useTheme()
  const renderer = useRenderer()
  // Collapsed by default: one summary line for the whole turn. Click to
  // open the full per-step table, click again to close.
  const [expanded, setExpanded] = createSignal(false)
  const [hover, setHover] = createSignal(false)
  const verbose = () => config.data.debug?.turn_tokens === "verbose"
  const steps = createMemo(() => {
    let previousCache = props.previousCache
    return props.messageIDs.flatMap((messageID) => {
      const message = props.message(messageID)
      if (message?.type !== "assistant" || !message.tokens) return []
      const total =
        message.tokens.input +
        message.tokens.output +
        message.tokens.reasoning +
        message.tokens.cache.read +
        message.tokens.cache.write
      if (total === 0) return []
      const newTokens = total - message.tokens.cache.read
      const currentCache = { read: message.tokens.cache.read, model: message.model }
      const reuseDrop = cacheReuseDrop(previousCache, currentCache)
      previousCache = currentCache
      return [
        {
          finish: message.finish === "tool-calls" ? "tool-call" : (message.finish ?? "unknown"),
          tools: verbose() ? message.content.filter((part) => part.type === "tool") : [],
          newTokens,
          cached: message.tokens.cache.read,
          total,
          reuseDrop,
        },
      ]
    })
  })
  const columns = createMemo(() => ({
    step: Math.max("Step".length, ...steps().map((item) => item.finish.length)),
    newTokens: Math.max("New".length, ...steps().map((item) => item.newTokens.toLocaleString().length)),
    cached: Math.max("Cached".length, ...steps().map((item) => item.cached.toLocaleString().length)),
    total: Math.max("Total".length, ...steps().map((item) => item.total.toLocaleString().length)),
  }))
  const summary = createMemo(() => {
    const items = steps()
    const latest = items.at(-1)
    return {
      count: items.length,
      latestNewTokens: latest?.newTokens ?? 0,
      latestCached: latest?.cached ?? 0,
      latestTotal: latest?.total ?? 0,
      reuseDrops: items.filter((item) => item.reuseDrop !== undefined).length,
    }
  })
  return (
    <Show when={Boolean(config.data.debug?.turn_tokens) && steps().length > 0}>
      <box paddingLeft={3} flexDirection="column">
        <box
          flexDirection="row"
          onMouseOver={() => setHover(true)}
          onMouseOut={() => setHover(false)}
          onMouseUp={() => {
            if (renderer.getSelection()?.getSelectedText()) return
            setExpanded((value) => !value)
          }}
        >
          <text fg={hover() ? theme.text.base : theme.text.muted} wrapMode="none">
            <span>{expanded() ? "- " : "+ "}</span>
            <span style={{ attributes: TextAttributes.BOLD }}>Tokens</span>
            <span>
              : {summary().count} {summary().count === 1 ? "step" : "steps"} · latest:{" "}
              {summary().latestNewTokens.toLocaleString()} new · {summary().latestCached.toLocaleString()} cached ·{" "}
              {summary().latestTotal.toLocaleString()} total
            </span>
            <Show when={summary().reuseDrops > 0}>
              <span style={{ fg: theme.text.feedback.warning.base }}>
                {" "}
                · ! {summary().reuseDrops} likely cache {summary().reuseDrops === 1 ? "bust" : "busts"}
              </span>
            </Show>
          </text>
        </box>
        <Show when={expanded()}>
          <box paddingLeft={INLINE_TOOL_ICON_WIDTH}>
            <text fg={theme.text.muted} attributes={TextAttributes.ITALIC}>
              {"Step".padEnd(columns().step + 2)}
              {"New".padStart(columns().newTokens)}
              {"  "}
              {"Cached".padStart(columns().cached)}
              {"  "}
              {"Total".padStart(columns().total)}
            </text>
          </box>
          <For each={steps()}>
            {(item) => (
              <box paddingLeft={INLINE_TOOL_ICON_WIDTH} flexDirection="column">
                <text fg={verbose() && item.finish === "tool-call" ? undefined : theme.text.muted}>
                  {item.finish.padEnd(columns().step + 2)}
                  <span style={{ attributes: TextAttributes.BOLD }}>
                    {item.newTokens.toLocaleString().padStart(columns().newTokens)}
                  </span>
                  {"  "}
                  {item.cached.toLocaleString().padStart(columns().cached)}
                  {"  "}
                  {item.total.toLocaleString().padStart(columns().total)}
                </text>
                <TurnTokenToolCalls tools={item.tools} />
                <Show when={item.reuseDrop !== undefined}>
                  <text fg={theme.text.feedback.warning.base}>
                    ! Likely cache bust: {item.reuseDrop?.toLocaleString()} fewer cached tokens than the previous step
                  </text>
                </Show>
              </box>
            )}
          </For>
        </Show>
      </box>
    </Show>
  )
}

function TurnTokenToolCalls(props: { tools: SessionMessageAssistantTool[] }) {
  const theme = useTheme()
  const nameWidth = () => Math.max(0, ...props.tools.map((tool) => tool.name.length)) + 2
  return (
    <Show when={props.tools.length > 0}>
      <box paddingLeft={2} flexDirection="column">
        <For each={props.tools}>
          {(tool) => (
            <box flexDirection="row">
              <text width={nameWidth()} flexShrink={0} fg={theme.text.muted} attributes={TextAttributes.BOLD}>
                {tool.name}
              </text>
              <text fg={theme.text.muted} attributes={TextAttributes.DIM} wrapMode="word" flexGrow={1} minWidth={0}>
                {turnTokenToolSummary(tool)}
              </text>
            </box>
          )}
        </For>
      </box>
    </Show>
  )
}

function turnTokenToolSummary(tool: SessionMessageAssistantTool) {
  const data = tool.state.input
  if (typeof data === "string") return data
  const primaryKey = ["command", "id", "pattern", "url", "query", "path", "description", "code"].find(
    (key) => key in data,
  )
  const input = Object.entries(data).filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
  const primary = input.find(([key]) => key === primaryKey)?.[1]
  const details = input.filter(([key]) => key !== primaryKey).map(([key, value]) => `${key}: ${String(value)}`)
  return [primary === undefined ? "" : String(primary), ...details].filter(Boolean).join("  ")
}

export function BackgroundToolHint(props: { messages: SessionMessageInfo[] }) {
  const theme = useTheme()
  const shortcut = Keymap.useShortcut("session.background")
  const running = createMemo(() => {
    if (!shortcut()) return
    const current = props.messages.findLast(
      (message): message is SessionMessageAssistant => message.type === "assistant" && !message.time.completed,
    )
    const part = current?.content.find((part): part is SessionMessageAssistantTool => {
      if (part.type !== "tool" || part.state.status !== "running") return false
      return canonicalToolName(part.name) === "shell"
    })
    if (!current || !part) return
    return { key: `${current.id}:${part.id}`, started: part.time.ran ?? part.time.created }
  })
  const visible = createDelayedPresence(
    running,
    (tool) => Math.max(0, BACKGROUND_TOOL_HINT_DELAY - (Date.now() - tool.started)),
    (previous, next) => previous.key === next.key && previous.started === next.started,
  )
  return (
    <Show when={visible() && shortcut()}>
      {(value) => (
        <box marginTop={1} paddingLeft={3} flexShrink={0}>
          <text fg={theme.text.muted}>
            Appuyez sur <span style={{ fg: theme.text.base }}>{value()}</span> pour placer la tâche en arrière-plan
          </text>
        </box>
      )}
    </Show>
  )
}

function SessionMessageView(props: { message: SessionMessageInfo }) {
  return (
    <Switch>
      <Match when={props.message.type === "user"}>
        <UserMessage message={props.message as SessionMessageUser} />
      </Match>
      <Match when={props.message.type === "shell"}>
        <ShellMessage message={props.message as Extract<SessionMessageInfo, { type: "shell" }>} />
      </Match>
      <Match
        when={
          props.message.type === "agent-switched" ||
          props.message.type === "model-switched" ||
          props.message.type === "location-switched"
        }
      >
        <SessionSwitchMessageV2 message={props.message} />
      </Match>
      <Match
        when={props.message.type === "system" || props.message.type === "synthetic" || props.message.type === "skill"}
      >
        <Show when={props.message.type === "skill"} fallback={<SessionNoticeMessageV2 message={props.message} />}>
          <SessionSkillMessage message={props.message as Extract<SessionMessageInfo, { type: "skill" }>} />
        </Show>
        <SessionMedia match={(item) => item.id === `${props.message.id}:generated`} />
      </Match>
      <Match when={props.message.type === "compaction"}>
        <CompactionMessage message={props.message as Extract<SessionMessageInfo, { type: "compaction" }>} />
      </Match>
      <Match when={props.message.type === "idle" ? props.message.error : undefined}>
        {(error) => <ExecutionError error={error()} />}
      </Match>
    </Switch>
  )
}

function ExecutionError(props: { error: NonNullable<Extract<SessionMessageInfo, { type: "idle" }>["error"]> }) {
  const theme = useTheme()
  return (
    <box paddingLeft={3} paddingRight={1}>
      <text fg={theme.text.feedback.error.base} wrapMode="word">
        {formatSessionError(props.error)}
      </text>
    </box>
  )
}

function SessionPartView(props: {
  partRef: PartRef
  message: (messageID: string) => SessionMessageInfo | undefined
  images?: boolean
}) {
  const message = createMemo(() => props.message(props.partRef.messageID))
  const part = createMemo(() => {
    const item = message()
    if (item?.type !== "assistant") return
    return resolvePart(item, props.partRef.partID)
  })
  return (
    <Show when={part()}>
      {(item) => (
        <Switch>
          <Match when={item().type === "text"}>
            <TextPart
              part={item() as SessionMessageAssistantText}
              partID={props.partRef.partID}
              message={message() as SessionMessageAssistant}
              last={false}
            />
          </Match>
          <Match when={item().type === "reasoning"}>
            <ReasoningPart
              part={item() as SessionMessageAssistantReasoning}
              message={message() as SessionMessageAssistant}
              last={false}
            />
          </Match>
          <Match when={item().type === "tool"}>
            <ToolPart
              part={item() as SessionMessageAssistantTool}
              messageID={props.partRef.messageID}
              images={props.images}
            />
          </Match>
        </Switch>
      )}
    </Show>
  )
}

function AssistantFooter(props: { message: SessionMessageAssistant }) {
  const ctx = use()
  const config = useConfig()
  const data = useData()
  const local = useLocal()
  const theme = useTheme()
  const model = createMemo(
    () =>
      ctx
        .models()
        .find((model) => model.providerID === props.message.model.providerID && model.id === props.message.model.id)
        ?.name ?? `${props.message.model.providerID}/${props.message.model.id}`,
  )
  const messages = createMemo(() => data.session.message.list(ctx.sessionID))
  const turn = () => ({ index: ctx.messageIndex(props.message.id), legacy: ctx.legacyTurns() })
  const duration = createMemo(() => SessionTurn.duration(messages(), props.message, turn()))
  const tokensPerSecond = createMemo(() => SessionTurn.tokensPerSecond(messages(), props.message, turn()))
  const interrupted = createMemo(() => props.message.error?.message === "Step interrupted")
  const freeLimit = createMemo(() => props.message.error?.type === "provider.free-limit")
  const limitNotice = useLimitNotice(() => props.message)
  return (
    <>
      <Show when={props.message.error && !interrupted() && !props.message.retry}>
        <Switch
          fallback={
            <box paddingLeft={3} paddingRight={1}>
              <text fg={theme.text.feedback.error.base} wrapMode="word">
                {formatSessionError(props.message.error)}
              </text>
            </box>
          }
        >
          <Match when={freeLimit()}>
            <FreeLimitNotice message={props.message} />
          </Match>
          <Match when={limitNotice()}>{(notice) => <UsageLimitNotice notice={notice()} />}</Match>
        </Switch>
      </Show>
      <AssistantRetry retry={props.message.retry} />
      <box paddingLeft={3} marginTop={props.message.retry || (props.message.error && !interrupted()) ? 1 : 0}>
        <text>
          <span style={{ fg: props.message.error ? theme.text.muted : local.agent.color(props.message.agent) }}>
            {Locale.agentLabel(props.message.agent)}
          </span>
          <Show when={ctx.terminal.width >= 28}>
            <span style={{ fg: theme.text.muted }}> · {model()}</span>
          </Show>
          <Show when={duration() && (ctx.terminal.width < 28 || ctx.terminal.width >= 36)}>
            <span style={{ fg: theme.text.muted }}> · {Locale.duration(duration())}</span>
          </Show>
          <Show when={config.data.session.tps && tokensPerSecond()}>
            {(value) => <span style={{ fg: theme.text.muted }}> · {value().toFixed(1)} tok/s</span>}
          </Show>
          <Show when={interrupted()}>
            <span style={{ fg: theme.text.muted }}> · interrompu</span>
          </Show>
        </text>
      </box>
    </>
  )
}

function SessionSwitchMessageV2(props: { message: SessionMessageInfo }) {
  const ctx = use()
  const theme = useTheme()
  if (props.message.type === "location-switched")
    return (
      <box paddingLeft={3}>
        <text>
          <span style={{ fg: theme.text.muted }}>↳ Déplacé vers </span>
          <span style={{ fg: theme.text.feedback.info.base }}>{props.message.location.directory}</span>
        </text>
      </box>
    )
  const text = () => {
    if (props.message.type === "agent-switched") {
      const agent = Locale.agentLabel(props.message.agent)
      if (props.message.previous && props.message.previous !== props.message.agent)
        return `Agent basculé de ${Locale.agentLabel(props.message.previous)} vers ${agent}`
      return `Agent basculé vers ${agent}`
    }
    if (props.message.type === "model-switched")
      return switchLabel(props.message.model, ctx.models(), props.message.previous)
    return ""
  }
  return (
    <box paddingLeft={3}>
      <text fg={theme.text.muted}>{text()}</text>
    </box>
  )
}

function SessionNoticeMessageV2(props: { message: SessionMessageInfo }) {
  const ctx = use()
  const theme = useTheme()
  const renderer = useRenderer()
  const { navigate } = useRoute()
  const [hover, setHover] = createSignal(false)
  const metadata = () => (props.message.type === "synthetic" ? props.message.metadata : undefined)
  const source = () => stringValue(metadata()?.source)
  const completion = () => source() === "subagent" || source() === "shell" || source() === "codemode"
  const childID = () => (source() === "subagent" ? stringValue(metadata()?.childID) : undefined)
  const state = () => stringValue(metadata()?.state)
  const actor = () => {
    if (source() === "shell") return "Shell"
    if (source() === "codemode") return "Script"
    return Locale.titlecase(stringValue(metadata()?.agent) ?? "Subagent")
  }
  const text = () => {
    if (props.message.type === "system") return props.message.description ?? "Instructions updated"
    if (props.message.type === "synthetic") return props.message.description ?? ""
    return ""
  }
  const description = () => {
    if (source() === "codemode") return stringValue(metadata()?.jobID) ?? ""
    return source() === "shell" ? text().replace(/\s+/g, " ").trim() : text()
  }
  const status = () => {
    if (state() === "completed") return "finished"
    if (state() === "error") return "failed"
    return state() ?? "finished"
  }
  const heading = () => `${state() === "completed" ? "↳" : "!"} ${actor()} ${status()}`
  const suffix = () => Locale.truncateWidth(` · ${description()}`, Math.max(0, ctx.width - 3 - stringWidth(heading())))
  const color = () => {
    if (state() === "error") return theme.text.feedback.error.base
    if (state() === "cancelled") return theme.text.feedback.warning.base
    if (hover() && childID()) return theme.text.base
    return theme.text.feedback.info.base
  }
  return (
    <Show
      when={completion()}
      fallback={
        <InlineToolRow icon={source() === "goal" ? "◎" : "◈"} color={theme.text.muted} pending="Notice" complete={true}>
          {text()}
        </InlineToolRow>
      }
    >
      <box
        marginLeft={3}
        onMouseOver={() => childID() && setHover(true)}
        onMouseOut={() => setHover(false)}
        onMouseUp={() => {
          if (renderer.getSelection()?.getSelectedText()) return
          const id = childID()
          if (id) navigate({ type: "session", sessionID: id })
        }}
      >
        <text wrapMode="none">
          <span style={{ fg: color() }}>{heading()}</span>
          <span style={{ fg: theme.text.muted }}>{suffix()}</span>
        </text>
      </box>
    </Show>
  )
}

function SessionSkillMessage(props: { message: Extract<SessionMessageInfo, { type: "skill" }> }) {
  const theme = useTheme()
  return (
    <InlineToolRow icon="→" color={theme.text.muted} pending="Skill" complete={true}>
      Skill {props.message.name}
    </InlineToolRow>
  )
}

function CompactionMessage(props: { message: Extract<SessionMessageInfo, { type: "compaction" }> }) {
  const ctx = use()
  const theme = useTheme()
  const { currentSyntax: syntax } = useThemes()
  const plugins = usePlugin()
  const status = () => props.message.status
  const cancelled = () => props.message.status === "failed" && props.message.error.type === "aborted"
  const text = () =>
    props.message.status === "failed" ? (cancelled() ? "" : props.message.error.message) : props.message.summary
  const content = createMemo(() => text().trim())
  const links = useSessionLinks()
  const math = useInlineMath()
  const find = useFindHighlight(() => ({ messageID: props.message.id, partID: "message", text: content() }))
  const color = () => (status() === "failed" && !cancelled() ? theme.text.feedback.error.base : theme.text.muted)
  // Usage of the compaction request itself; the resulting context size only shows on the next assistant step.
  const usage = () => {
    if (props.message.status === "running" || !props.message.tokens) return
    const tokens = props.message.tokens
    const input = tokens.input + tokens.cache.read + tokens.cache.write
    const output = tokens.output + tokens.reasoning
    if (input + output <= 0) return
    return `${Locale.number(input)} in · ${Locale.number(output)} out`
  }
  return (
    <box>
      <box flexDirection="row" alignItems="center">
        <box border={["top"]} borderColor={color()} flexGrow={1} />
        <box flexDirection="row" gap={1} paddingLeft={1} paddingRight={1}>
          <Switch>
            <Match when={status() === "running"}>
              <Show when={ctx.config.animations ?? true} fallback={<text fg={color()}>⋯</text>}>
                <spinner frames={SPINNER_FRAMES} interval={80} color={color()} />
              </Show>
            </Match>
            <Match when={status() === "failed" && !cancelled()}>
              <text fg={color()}>✗</text>
            </Match>
          </Switch>
          <text fg={color()}>
            {props.message.status === "completed" && props.message.native?.messages
              ? "Provider compaction"
              : "Compaction"}
          </text>
          <Show when={cancelled()}>
            <text fg={color()}>· cancelled</text>
          </Show>
          <Show when={usage()}>
            <text fg={color()}>· {usage()}</text>
          </Show>
        </box>
        <box border={["top"]} borderColor={color()} flexGrow={1} />
      </box>
      <Show when={content()}>
        <box paddingTop={1} paddingLeft={3}>
          <markdown
            ref={(renderable) => {
              links(renderable)
              math(renderable)
              find(renderable)
            }}
            syntaxStyle={syntax()}
            renderBlock={plugins.markdown()}
            streaming={status() === "running"}
            content={content()}
            tableOptions={{ style: "grid", cellPaddingX: 1, borderColor: theme.border.base }}
            conceal={ctx.markdownMode() === "rendered"}
            fg={theme.markdown.text}
            bg={theme.background.base}
          />
        </box>
      </Show>
    </box>
  )
}

function CompactionQueued() {
  const theme = useTheme()
  return (
    <box flexDirection="row" alignItems="center">
      <box border={["top"]} borderColor={theme.border.base} flexGrow={1} />
      <box flexDirection="row" gap={1} paddingLeft={1} paddingRight={1}>
        <text fg={theme.text.muted}>◇</text>
        <text fg={theme.text.muted}>Compactage en file d’attente</text>
      </box>
      <box border={["top"]} borderColor={theme.border.base} flexGrow={1} />
    </box>
  )
}

export function RevertMessage(props: {
  count: number
  files: ReadonlyArray<{
    readonly file: string
    readonly status: "added" | "modified" | "deleted"
    readonly additions: number
    readonly deletions: number
  }>
}) {
  const ctx = use()
  const theme = useTheme()
  const route = useRouteData("session")
  const client = useClient()
  const toast = useToast()
  const renderer = useRenderer()
  const [hover, setHover] = createSignal(false)
  const redoKey = Keymap.useShortcut("session.redo")
  return (
    <box
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={() => {
        if (renderer.getSelection()?.getSelectedText()) return
        void (async () => {
          const error = await client.api.session.revert.clear({ sessionID: route.sessionID }).then(
            () => undefined,
            (error) => error,
          )
          if (error) toast.show({ message: errorMessage(error), variant: "error", duration: 5000 })
          if (!error) clearRestoredSessionPrompt(ctx.sessionID, renderer.widthMethod)
        })()
      }}
      flexShrink={0}
      marginTop={1}
      border={["left"]}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={theme.background.raised.base}
    >
      <box
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={2}
        paddingRight={2}
        backgroundColor={
          ctx.raised?.()
            ? hover()
              ? theme.decrease(theme.background.raised.base, 2)
              : theme.decrease(theme.background.raised.base)
            : hover()
              ? theme.decrease(theme.background.raised.base)
              : theme.background.raised.base
        }
      >
        <text fg={theme.text.muted}>
          {props.count} message{props.count === 1 ? "" : "s"} rétabli{props.count === 1 ? "" : "s"}
        </text>
        <Show when={props.files.length > 0}>
          <box paddingTop={1} paddingBottom={1} flexDirection="column">
            <For each={props.files}>
              {(file) => (
                <box flexDirection="row" gap={1} flexShrink={0}>
                  <text fg={theme.text.muted}>{statusLabel(file.status)}</text>
                  <FilePath
                    value={file.file}
                    maxWidth={Math.max(
                      2,
                      ctx.width -
                        7 -
                        (file.additions > 0 ? stringWidth(`+${file.additions}`) + 1 : 0) -
                        (file.deletions > 0 ? stringWidth(`-${file.deletions}`) + 1 : 0),
                    )}
                    fg={theme.text.base}
                  />
                  <Show when={file.additions > 0}>
                    <text fg={theme.diff.text.added}>+{file.additions}</text>
                  </Show>
                  <Show when={file.deletions > 0}>
                    <text fg={theme.diff.text.removed}>-{file.deletions}</text>
                  </Show>
                </box>
              )}
            </For>
          </box>
        </Show>
        <text fg={theme.text.muted}>
          <span style={{ fg: theme.text.base }}>{redoKey()}</span> or /redo to restore
        </text>
      </box>
    </box>
  )
}
