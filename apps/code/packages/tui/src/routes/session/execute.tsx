// Vues des appels Execute, Edit, Patch et des dialogues associés.
import { PatchDiff } from "../../component/patch-diff"
import { TodoItem } from "../../component/todo-item"
import { usePathFormatter } from "../../context/path-format"
import { useTuiTerminalEnvironment } from "../../context/runtime"
import { useTheme, useThemes } from "../../context/theme"
import { useDialog } from "../../ui/dialog"
import { FilePath } from "../../ui/file-path"
import { collapseToolOutput } from "../../util/collapse-tool-output"
import { filetype } from "../../util/filetype"
import { normalizePath } from "../../util/path"
import { parseTodos } from "../../util/todo"
import { executeCalls, executeCallSummary, fitExecuteCallSummary, type ExecuteCall } from "../../util/tool-display"
import { DialogExecute } from "./dialog-execute"
import { INLINE_TOOL_ICON_WIDTH } from "./message-parts"
import {
  parseScriptChanges,
  PatchedFiles,
  parseApplyPatchFiles,
  stringValue,
  recordValue,
  parseQuestions,
  parseQuestionAnswers,
  parseDiagnostics,
} from "./parse"
import { use } from "./render-context"
import { InlineTool, BlockTool, type ToolProps } from "./tools"
import type { RGBA } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createMemo, createSignal, For, Index, Match, Show, Switch, type Accessor } from "solid-js"
import stripAnsi from "strip-ansi"

export function ExecuteCallSummaryRow(props: { call: ExecuteCall; expanded?: boolean; color?: RGBA }) {
  let measured: number | undefined
  const [width, setWidth] = createSignal<number>()
  const hasUrl = () =>
    Object.values(props.call.input ?? {}).some((value) => typeof value === "string" && /^\s*https?:\/\//i.test(value))
  const summary = () => {
    if (props.expanded) return props.call.tool
    if (!hasUrl()) return executeCallSummary(props.call)
    const limit = width() ?? measured
    return limit === undefined ? executeCallSummary(props.call) : fitExecuteCallSummary(props.call, limit)
  }

  return (
    <box
      flexDirection="row"
      onSizeChange={function () {
        measured = Math.max(0, this.width - INLINE_TOOL_ICON_WIDTH)
        if (hasUrl() || width() !== undefined) setWidth(measured)
      }}
    >
      <box width={INLINE_TOOL_ICON_WIDTH} flexShrink={0}>
        <text fg={props.color}>{props.call.status === "error" ? "✗" : "›"}</text>
      </box>
      <text flexGrow={1} wrapMode="none" truncate fg={props.color}>
        {summary()}
      </text>
    </box>
  )
}

function ExecuteCallView(props: { call: Accessor<ExecuteCall> }) {
  const theme = useTheme()
  const renderer = useRenderer()
  const [expanded, setExpanded] = createSignal(false)
  const [hover, setHover] = createSignal(false)
  const input = createMemo(() => Object.entries(props.call().input ?? {}))
  const expandable = createMemo(() => input().length > 0)
  const expandedColor = createMemo(() => theme.decrease(theme.text.muted))
  const color = createMemo(() => {
    if (props.call().status === "error") return theme.text.feedback.error.base
    if (hover()) return theme.text.base
    return expanded() || props.call().status === "interrupted" ? expandedColor() : theme.text.muted
  })

  return (
    <box
      paddingLeft={3}
      onMouseOver={() => expandable() && setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={() => {
        if (!expandable() || renderer.getSelection()?.getSelectedText()) return
        setExpanded((value) => !value)
      }}
    >
      <ExecuteCallSummaryRow call={props.call()} expanded={expanded()} color={color()} />
      <Show when={expanded()}>
        <box paddingLeft={1} border={["left"]} borderColor={expandedColor()}>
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
        </box>
      </Show>
    </box>
  )
}

// The `execute` tool streams child tool calls through metadata, not a child session like Task.
export function Execute(props: ToolProps) {
  const ctx = use()
  const theme = useTheme()
  const dialog = useDialog()
  const isLoading = createMemo(() => props.part.state.status === "streaming" || props.part.state.status === "running")
  const calls = createMemo(() => executeCalls(props.metadata.toolCalls))
  // One block per change a script made, in order; a change past the size cap or to a binary file has no patch.
  const files = createMemo(() => parseScriptChanges(props.metadata.files))
  const output = createMemo(() => stripAnsi(props.output?.trim() ?? ""))
  const hasRuntimeError = createMemo(() => props.metadata.error === true || props.part.state.status === "error")
  const outputPreview = createMemo(() => collapseToolOutput(output(), 4, 4 * Math.max(20, ctx.width - 6)).output)
  const showOutput = createMemo(() => output() && hasRuntimeError())
  const openDetails = () => {
    // The dialog outlives this row, whose props go stale when a resync drops the message.
    const part = props.part
    dialog.replace(() => <DialogExecute part={part} />)
  }

  return (
    <>
      <InlineTool
        icon={hasRuntimeError() ? "✗" : props.part.state.status === "completed" ? "✓" : "│"}
        color={hasRuntimeError() ? theme.text.feedback.error.base : undefined}
        spinner={isLoading()}
        pending="execute"
        complete={true}
        part={props.part}
        onClick={openDetails}
        onErrorClick={openDetails}
      >
        execute
      </InlineTool>
      <Index each={calls()}>{(call) => <ExecuteCallView call={call} />}</Index>
      <Show when={showOutput()}>
        <box paddingLeft={3}>
          <For each={outputPreview().split("\n")}>
            {(line, index) => (
              <text fg={theme.text.feedback.error.base}>
                {index() === 0 ? "↳ " : "  "}
                {line}
              </text>
            )}
          </For>
        </box>
      </Show>
      <Show when={files().length > 0}>
        <box marginTop={1}>
          <PatchedFiles files={files()} />
        </box>
      </Show>
    </>
  )
}

export function Edit(props: ToolProps) {
  const ctx = use()
  const theme = useTheme()
  const { currentSyntax: syntax } = useThemes()
  const pathFormatter = usePathFormatter()

  const view = createMemo(() => {
    const diffView = ctx.config.diffs?.view
    if (diffView === "unified") return "unified"
    if (diffView === "split") return "split"
    // Default to "auto" behavior
    return ctx.width > 120 ? "split" : "unified"
  })

  const file = createMemo(() => parseApplyPatchFiles(props.metadata.files)[0])
  const path = createMemo(() => file()?.relativePath ?? stringValue(props.input.path))

  return (
    <Switch>
      <Match when={file()}>
        {(item) => (
          <BlockTool path={{ label: "← Edit", value: pathFormatter.format(path()) }} part={props.part}>
            <box paddingLeft={1} paddingRight={1}>
              <PatchDiff
                diff={item().patch}
                hunkFg={theme.diff.text.hunkHeader}
                view={view()}
                filetype={filetype(path())}
                syntaxStyle={syntax()}
                showLineNumbers={true}
                width="100%"
                wrapMode={ctx.diffWrapMode()}
                fg={theme.text.base}
                addedBg={theme.diff.background.added}
                removedBg={theme.diff.background.removed}
                contextBg={theme.diff.background.context}
                addedSignColor={theme.diff.highlight.added}
                removedSignColor={theme.diff.highlight.removed}
                lineNumberFg={theme.diff.lineNumber.text}
                lineNumberBg={theme.diff.background.context}
                addedLineNumberBg={theme.diff.lineNumber.background.added}
                removedLineNumberBg={theme.diff.lineNumber.background.removed}
              />
            </box>
            <Diagnostics diagnostics={props.metadata.diagnostics} filePath={stringValue(props.input.path) ?? ""} />
          </BlockTool>
        )}
      </Match>
      <Match when={true}>
        <BlockTool
          path={
            stringValue(props.input.path)
              ? { label: "← Edit", value: pathFormatter.format(stringValue(props.input.path)) }
              : undefined
          }
          title={stringValue(props.input.path) ? undefined : "# Preparing edit…"}
          part={props.part}
          spinner={props.part.state.status === "streaming"}
        />
      </Match>
    </Switch>
  )
}

export function ApplyPatch(props: ToolProps) {
  const ctx = use()
  const theme = useTheme()
  const pathFormatter = usePathFormatter()
  const files = createMemo(() => parseApplyPatchFiles(props.metadata.files))
  const targets = createMemo(() => {
    const patch = stringValue(props.input.patchText)
    if (!patch) return []
    return [...patch.matchAll(/\*\*\* (?:Add|Update|Delete) File: ([^\r\n]+)/g)].map((match) => match[1].trim())
  })
  const applied = createMemo(() => {
    const applied = props.metadata.applied
    if (!Array.isArray(applied)) return []
    return applied.flatMap((value) => {
      const item = recordValue(value)
      const type = stringValue(item?.type)
      const resource = stringValue(item?.resource)
      return type && resource ? [{ type, resource }] : []
    })
  })
  return (
    <Switch>
      <Match when={files().length > 0}>
        <PatchedFiles files={files()} part={props.part} />
      </Match>
      <Match when={applied().length > 0}>
        <box flexDirection="column" gap={1}>
          <For each={applied()}>
            {(file) => (
              <BlockTool
                path={{
                  label: file.type === "add" ? "# Created" : file.type === "delete" ? "# Deleted" : "← Patched",
                  value: pathFormatter.format(file.resource),
                }}
                part={props.part}
              >
                <FilePath
                  value={file.resource}
                  maxWidth={Math.max(2, ctx.width - 5)}
                  fg={file.type === "delete" ? theme.diff.text.removed : theme.text.muted}
                />
              </BlockTool>
            )}
          </For>
        </box>
      </Match>
      <Match when={true}>
        <BlockTool
          path={
            targets().length === 1
              ? {
                  label: props.part.state.status === "error" ? "# Patch failed" : "Patching",
                  value: pathFormatter.format(targets()[0]),
                }
              : undefined
          }
          title={
            targets().length === 1 ? undefined : props.part.state.status === "error" ? "# Patch failed" : "Patching"
          }
          part={props.part}
          spinner={props.part.state.status === "streaming" || props.part.state.status === "running"}
          headerColor={props.part.state.status === "error" ? theme.text.feedback.error.base : undefined}
          errorColor={props.part.state.status === "error" ? theme.text.muted : undefined}
        />
      </Match>
    </Switch>
  )
}

export function TodoWrite(props: ToolProps) {
  const theme = useTheme()
  const todos = createMemo(() => parseTodos(props.input.todos))
  return (
    <Switch>
      <Match when={props.part.state.status === "completed" && todos().length > 0}>
        <BlockTool title="# Todos" part={props.part}>
          <box>
            <For each={todos()}>{(todo) => <TodoItem theme={theme} todo={todo} />}</For>
          </box>
        </BlockTool>
      </Match>
      <Match when={true}>
        <InlineTool
          icon="⚙"
          pending="Updating todos…"
          complete={props.part.state.status === "completed" || props.part.state.status === "error"}
          part={props.part}
        >
          {props.part.state.status === "error" ? "Échec de la mise à jour des tâches" : "Cleared todos"}
        </InlineTool>
      </Match>
    </Switch>
  )
}

export function Question(props: ToolProps) {
  const theme = useTheme()
  const questions = createMemo(() => parseQuestions(props.input.questions))
  const answers = createMemo(() => parseQuestionAnswers(props.metadata.answers))
  const count = createMemo(() => questions().length)

  function format(answer?: ReadonlyArray<string>) {
    if (!answer?.length) return "(no answer)"
    return answer.join(", ")
  }

  return (
    <Switch>
      <Match when={answers()}>
        <BlockTool title="# Questions" part={props.part}>
          <box gap={1}>
            <For each={questions()}>
              {(q, i) => (
                <box flexDirection="column">
                  <text fg={theme.text.muted}>{q.question}</text>
                  <text fg={theme.text.base}>{format(answers()?.[i()])}</text>
                </box>
              )}
            </For>
          </box>
        </BlockTool>
      </Match>
      <Match when={true}>
        <InlineTool icon="→" pending="Asking questions…" complete={count()} part={props.part}>
          Asked {count()} question{count() !== 1 ? "s" : ""}
        </InlineTool>
      </Match>
    </Switch>
  )
}

export function Skill(props: ToolProps) {
  const name = createMemo(() => stringValue(props.metadata.name) ?? stringValue(props.input.id))
  return (
    <InlineTool icon="→" pending="Loading skill…" complete={name()} part={props.part}>
      Skill "{name()}"
    </InlineTool>
  )
}

export function Diagnostics(props: { diagnostics: unknown; filePath: string }) {
  const theme = useTheme()
  const terminalEnvironment = useTuiTerminalEnvironment()
  const errors = createMemo(() => {
    const normalized = normalizePath(
      typeof props.filePath === "string" ? props.filePath : "",
      terminalEnvironment.platform,
    )
    return parseDiagnostics(props.diagnostics, normalized)
  })

  return (
    <Show when={errors().length}>
      <box>
        <For each={errors()}>
          {(diagnostic) => (
            <text fg={theme.text.feedback.error.base}>
              Error [{diagnostic.range.start.line + 1}:{diagnostic.range.start.character + 1}] {diagnostic.message}
            </text>
          )}
        </For>
      </box>
    </Show>
  )
}
