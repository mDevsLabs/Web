// Current Session tool presentation grouped by visual family.
import {
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
  Index,
  on,
  untrack,
  useContext,
  type JSX,
} from "solid-js"
import { Option } from "effect"
import { Dynamic } from "solid-js/web"
import { useData } from "../context"
import { useFileComponent } from "@mdevs/mai-ui/context/file"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { BasicTool, GenericTool } from "../components/basic-tool"
import { Icon } from "@mdevs/mai-ui/icon"
import { ToolErrorCard } from "../components/tool-error-card"
import { checksum } from "@mdevs/mai-util/encode"
import { formatExecuteOutput } from "@mdevs/mai-util/execute-output"
import { Badge } from "@mdevs/mai-ui/badge"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@mdevs/mai-ui/dialog"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { TextShimmer } from "@mdevs/mai-ui/text-shimmer"
import type { SessionMessageShell } from "@mdevs/mai-client/promise"
import {
  executeToolCallArgs,
  executeToolCallCount,
  executeToolCalls,
  executeToolErrorIndex,
  executeToolSubtitle,
  type ExecuteToolCall,
} from "../message/current-tool-state"
import { createCopyFeedback } from "../components/copy"
import { stripAnsi } from "./ansi"
import { createShellFollower } from "./shell-output"
import { createShellRunState, shellRunProps, transitionShellRun, viewShellRun, type ShellRunEvent } from "./run-machine"
import { LinkedText } from "../components/linked-text"

import {
  ShellSubmessage,
  toolInput,
  toolMetadata,
  decodeString,
  ToolRegistry,
  ConsoleOutput,
  selectsRowText,
  ExecuteOutputRow,
} from "./tool-base"
import { ScriptOutputContext, scriptOutputText } from "./tool-script-changes"

ToolRegistry.register({
  name: "execute",
  render(props) {
    const i18n = useI18n()
    const data = useData()
    const dialog = useDialog()
    const pending = () => props.status === "streaming" || props.status === "running"
    const count = createMemo(() => executeToolCallCount(props.metadata))
    const subtitle = createMemo(() => executeToolSubtitle(props.metadata))
    // `full_codemode` draws the flat layout: a static title over steps that always show, Output after its changes.
    const flat = () => data.flag("full_codemode")
    const code = createMemo(() => (toolInput(props.input).code ?? "").trimEnd())

    // A runtime failure shows its output on the failing row; a successful script shows its result below the calls.
    const error = createMemo(() => {
      if (props.status !== "error" && props.metadata.error !== true) return undefined
      const fallback = i18n.t("ui.toolErrorCard.failed")
      const text = stripAnsi((props.status === "error" ? props.error : undefined) || props.output || fallback)

      return text.replace(/^Error:\s*/, "").trim() || fallback
    })

    const output = createMemo(() => scriptOutputText(props.status, props.output, props.metadata))
    // When its changes are drawn right after it, its Output row follows them: steps, changes, then Output.
    const placement = useContext(ScriptOutputContext)
    const outputHere = () => !!output() && !(flat() && props.id && placement.afterChanges(props.id))

    // A runtime failure belongs to the call that raised it; scripts can also fail outside any call.
    const owner = createMemo(() => executeToolErrorIndex(props.metadata))

    // A script can make thousands of calls, and a row costs as much to style as a line of a diff, so the list shows the
    // latest and reveals earlier ones on request.
    const [shown, setShown] = createSignal(executeCallsShown)
    const hidden = createMemo(() => Math.max(0, count() - shown()))
    const visible = createMemo(() => executeToolCalls(props.metadata, hidden()))

    const reveal = (event: { currentTarget: HTMLElement }) => {
      const list = event.currentTarget.parentElement
      setShown((count) => count + executeCallsRevealed)

      // The button leaves with the last hidden call, so focus moves on to the first call rather than the page.
      if (hidden() === 0) list?.querySelector<HTMLElement>('[data-slot="execute-tool-call"][tabindex]')?.focus()
    }

    const sawPending = pending()
    // A shimmer is six elements; a group opens dozens of finished scripts, so only one that ran while shown gets it.
    const shimmered = createMemo((was: boolean) => was || pending(), false)

    // The script is complete once the call leaves streaming, so the dialog can show it while it runs.
    const viewable = () => props.status !== "streaming" && !!code()

    const openDetails = () =>
      dialog.show(() => <ExecuteDetails code={code()} output={output()} error={error()} status={props.status} />)

    // Flat, the title is static and the calls always show under it: the block never collapses, whatever the timeline asks.
    return (
      <BasicTool
        {...props}
        icon="terminal"
        rail={false}
        hasContent={count() > 0 || !!error() || outputHere()}
        compact
        allowOpenWhilePending
        locked={flat() || props.locked}
        open={flat() ? true : props.open}
        forceOpen={flat() || props.forceOpen}
        onOpenChange={flat() ? undefined : props.onOpenChange}
        trigger={(open) => (
          <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title" data-execute-title={flat() ? "" : undefined}>
                <Show when={shimmered()} fallback={i18n.t("ui.tool.execute")}>
                  <TextShimmer text={i18n.t("ui.tool.execute")} active={pending()} />
                </Show>
              </span>
              <Show when={!flat() && !open() && subtitle()}>
                {(text) => <ShellSubmessage text={text()} animate={sawPending} />}
              </Show>
            </div>
          </div>
        )}
        action={
          viewable() ? (
            <Tooltip value={i18n.t("ui.tool.execute.viewCode")} placement="top">
              <IconButton
                icon={<Icon name="code" />}
                size="normal"
                variant="ghost"
                aria-label={i18n.t("ui.tool.execute.viewCode")}
                aria-haspopup="dialog"
                onClick={openDetails}
              />
            </Tooltip>
          ) : undefined
        }
      >
        <div data-component="execute-tool-calls" data-execute-layout={flat() ? "flat" : undefined}>
          <Show when={hidden()}>
            {(count) => (
              <button type="button" data-slot="execute-tool-call-more" onClick={reveal}>
                {i18n.plural("ui.common.moreCount", count())}
              </button>
            )}
          </Show>
          <Index each={visible()}>
            {(item) => (
              <ExecuteCallRow call={item().call} error={item().index === owner() ? error() : undefined} flat={flat()} />
            )}
          </Index>
          {/* A failure with no call, or one that belongs to a call still hidden above, shows on its own. */}
          <Show when={owner() < hidden() && error()}>{(text) => <ExecuteCallRow error={text()} flat={flat()} />}</Show>
          <Show when={outputHere() && output()}>{(value) => <ExecuteOutputRow output={value()} flat={flat()} />}</Show>
        </div>
      </BasicTool>
    )
  },
})

export const executeCallsShown = 10

export const executeCallsRevealed = 50

export function ExecuteDetails(props: { code: string; output: string; error?: string; status?: string }) {
  const i18n = useI18n()
  const fileComponent = useFileComponent()
  const lineCount = (text: string) => text.split("\n").length

  // Code Mode returns structured results as compact JSON; show those indented, and highlight a bare JSON result.
  const output = createMemo(() => formatExecuteOutput(props.output))

  // Code and output/error share one number gutter, sized to the longer block, so their content starts on the same column.
  const numberDigits = () =>
    String(
      Math.max(
        lineCount(props.code),
        props.error ? lineCount(props.error) : props.output ? lineCount(output().text) : 0,
      ),
    ).length

  const statusLabel = () =>
    props.error
      ? i18n.t("ui.toolErrorCard.failed")
      : props.status === "running"
        ? i18n.t("ui.tool.execute.running")
        : i18n.t("ui.tool.execute.completed")

  return (
    <Dialog size="large" fit>
      <DialogHeader>
        <div data-slot="execute-details-title">
          <DialogTitle>{i18n.t("ui.tool.execute")}</DialogTitle>
          <Badge variant={props.error ? "danger" : "neutral"}>{statusLabel()}</Badge>
        </div>
      </DialogHeader>
      <DialogBody class="min-h-0">
        <div data-component="execute-details" style={{ "--execute-details-number-width": `${numberDigits()}ch` }}>
          <ExecuteDetailsSection
            label={i18n.t("ui.tool.execute.code")}
            copy={props.code}
            copyLabel={i18n.t("ui.tool.execute.copyCode")}
          >
            <Dynamic
              component={fileComponent}
              mode="text"
              file={{ name: "execute.js", contents: props.code, cacheKey: checksum(props.code) }}
              overflow="wrap"
              lineHoverHighlight="disabled"
            />
          </ExecuteDetailsSection>
          <Show
            when={props.error}
            fallback={
              <Show when={props.output}>
                <ExecuteDetailsSection
                  label={i18n.t("ui.tool.execute.output")}
                  copy={output().text}
                  copyLabel={i18n.t("ui.tool.execute.copyOutput")}
                >
                  <Dynamic
                    component={fileComponent}
                    mode="text"
                    file={{
                      name: output().json !== undefined && output().rest === undefined ? "output.json" : "output.txt",
                      contents: output().text,
                      cacheKey: checksum(output().text),
                    }}
                    overflow="wrap"
                    lineHoverHighlight="disabled"
                  />
                </ExecuteDetailsSection>
              </Show>
            }
          >
            {(error) => (
              <ExecuteDetailsSection
                label={i18n.t("ui.tool.execute.error")}
                copy={error()}
                copyLabel={i18n.t("ui.toolErrorCard.copyError")}
              >
                <div data-tone="danger">
                  <Dynamic
                    component={fileComponent}
                    mode="text"
                    file={{ name: "error.txt", contents: error(), cacheKey: checksum(error()) }}
                    overflow="wrap"
                    lineHoverHighlight="disabled"
                  />
                </div>
              </ExecuteDetailsSection>
            )}
          </Show>
        </div>
      </DialogBody>
    </Dialog>
  )
}

export function ExecuteDetailsSection(props: {
  label: string
  copy: string
  copyLabel: string
  children: JSX.Element
}) {
  const i18n = useI18n()
  const copy = createCopyFeedback()

  return (
    <section data-slot="execute-details-section">
      <header data-slot="execute-details-section-header">
        <span data-slot="execute-details-section-label">{props.label}</span>
        <Tooltip
          value={copy.copied() ? i18n.t("ui.message.copied") : props.copyLabel}
          placement="top"
          forceOpen={copy.copied() || undefined}
        >
          <IconButton
            icon={<Icon name={copy.copied() ? "check" : "copy"} />}
            size="normal"
            variant="ghost-muted"
            aria-label={copy.copied() ? i18n.t("ui.message.copied") : props.copyLabel}
            onClick={() => copy.copy(props.copy)}
          />
        </Tooltip>
      </header>
      <div data-slot="execute-details-source">{props.children}</div>
    </section>
  )
}

// Whether the press that ends on `row` selected text in it, which the row keeps rather than toggling. A selection that
// neither starts nor ends in the row is not that press's: a text field keeps its selection after focus leaves it, and a
// press on a row the host made non-selectable clears nothing.

export function ExecuteCallRow(props: { call?: ExecuteToolCall; error?: string; flat?: boolean }) {
  const [open, setOpen] = createSignal(false)
  const args = createMemo(() => (props.call ? executeToolCallArgs(props.call) : []))
  const input = createMemo(() => Object.entries(props.call?.input ?? {}))
  const failed = () => !props.call || props.call.status === "error"
  const expandable = () => input().length > 0 || !!props.error
  const summary = () => (props.call ? args().join(", ") : props.error?.split("\n", 1)[0])
  // Only a call that ran while shown gets a shimmer, kept so it fades out when the call finishes.
  const shimmered = createMemo((was: boolean) => was || props.call?.status === "running", false)

  const toggle = (event: { currentTarget: HTMLElement }) => {
    if (!expandable() || selectsRowText(event.currentTarget)) return
    setOpen((value) => !value)
  }

  return (
    <div data-slot="execute-tool-call-item">
      <div
        data-slot="execute-tool-call"
        data-status={failed() ? "error" : props.call?.status}
        data-expanded={open() ? "true" : undefined}
        dir="ltr"
        role={expandable() ? "button" : undefined}
        tabIndex={expandable() ? 0 : undefined}
        aria-expanded={expandable() ? open() : undefined}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return
          event.preventDefault()
          toggle(event)
        }}
      >
        <Show when={!props.flat}>
          <Show when={failed()} fallback={<span data-slot="execute-tool-call-marker">›</span>}>
            <span data-slot="execute-tool-call-marker">
              <Icon name="outline-hexagonal-warning" size="small" />
            </span>
          </Show>
        </Show>
        <Show when={props.call}>
          {(call) => (
            <span data-slot="execute-tool-call-name">
              <Show when={shimmered()} fallback={call().tool}>
                <TextShimmer text={call().tool} active={call().status === "running"} />
              </Show>
            </span>
          )}
        </Show>
        {/* Flat, after the name, so every call's name lines up with the title; a failure without a call leads with it. */}
        <Show when={props.flat && failed()}>
          <span data-slot="execute-tool-call-marker">
            <Icon name="outline-hexagonal-warning" size="small" />
          </span>
        </Show>
        <Show when={!open() && summary()}>
          {(text) => (
            <span data-slot="execute-tool-call-args" title={text()}>
              {props.call ? `[${text()}]` : text()}
            </span>
          )}
        </Show>
        <Show when={props.error}>
          <span data-slot="execute-tool-call-arrow">›</span>
        </Show>
      </div>
      <Show when={open()}>
        <Show when={input().length > 0}>
          <dl data-slot="execute-tool-call-input" dir="ltr">
            <For each={input()}>
              {([key, value]) => (
                <div data-slot="execute-tool-call-input-entry">
                  <dt>{key}:</dt>
                  <dd>{Option.getOrElse(decodeString(value), () => JSON.stringify(value, null, 2))}</dd>
                </div>
              )}
            </For>
          </dl>
        </Show>
        <Show when={props.error}>
          {(error) => (
            <div data-slot="execute-tool-error" dir="ltr">
              <LinkedText text={error()} />
            </div>
          )}
        </Show>
      </Show>
    </div>
  )
}

ToolRegistry.register({
  name: "shell",
  render(props) {
    const i18n = useI18n()
    const data = useData()

    const runProps = () =>
      shellRunProps(
        {
          status: props.status,
          input: toolInput(props.input),
          metadata: toolMetadata(props.metadata),
          output: props.output,
        },
        (id) => data.shellRunning?.(id) === true,
      )

    const [run, setRun] = createSignal(createShellRunState(untrack(runProps)))

    const dispatch = (event: ShellRunEvent) => {
      const next = transitionShellRun(untrack(run), event)

      if (next !== untrack(run)) setRun(next)
    }

    // Synchronous, so the row never renders a pass with the previous phase.
    createComputed(on(runProps, (value) => dispatch({ type: "sync", props: value }), { defer: true }))
    const view = createMemo(() => viewShellRun(run()))
    // The trigger animates the command in only when the row mounted while the model was still writing it.
    const animateCommand = untrack(run).status === "writing"

    function Output() {
      const followID = createMemo(() => view().follow?.id)
      const followRunning = createMemo(() => view().follow?.running === true)

      createEffect(() => {
        const id = followID()
        const load = data.shellOutput

        if (id === undefined || !load) return

        const follower = createShellFollower({
          id,
          directory: data.directory,
          running: untrack(followRunning),
          load,
          onOutput: (output) => dispatch({ type: "output.received", shellID: id, output }),
        })

        createEffect(on(followRunning, (running) => follower.setRunning(running), { defer: true }))
        onCleanup(follower.dispose)
      })

      return <ConsoleOutput command={view().command} output={view().output} />
    }

    return (
      <BasicTool
        {...props}
        status={view().basicStatus}
        icon="terminal"
        rail={false}
        hasContent
        compact
        allowOpenWhilePending
        trigger={(open) => (
          <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer text={i18n.t("ui.tool.shell")} active={view().pending} />
              </span>
              <Show when={!open()}>
                <Show
                  when={view().command}
                  fallback={
                    <Show when={view().writingPlaceholder}>
                      <span data-slot="basic-tool-tool-subtitle">{i18n.t("ui.tool.shell.writingCommand")}</span>
                    </Show>
                  }
                >
                  {(command) => <ShellSubmessage text={command()} animate={animateCommand} />}
                </Show>
              </Show>
            </div>
          </div>
        )}
      >
        <Output />
      </BasicTool>
    )
  },
})

export function SessionShellMessage(props: {
  message: SessionMessageShell
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const i18n = useI18n()
  const render = ToolRegistry.render("shell") ?? GenericTool

  const error = createMemo(() => {
    const message = props.message

    if (message.status === "timeout") return i18n.t("ui.tool.shell.timeout")

    if (message.status === "killed") return i18n.t("ui.tool.shell.cancelled")

    if (message.status !== "exited" || message.exit === undefined || message.exit === 0) return

    return i18n.t("ui.tool.shell.exit", { code: message.exit })
  })

  return (
    <div data-component="session-shell-message" data-timeline-part-id={props.message.id}>
      <Dynamic
        component={render}
        tool="shell"
        input={{ command: props.message.command }}
        metadata={{
          shellID: props.message.shellID,
          status: props.message.status,
          exit: props.message.exit,
          truncated: props.message.output?.truncated,
        }}
        output={props.message.output?.output}
        status={props.message.status === "running" ? "running" : "completed"}
        defaultOpen={props.defaultOpen}
        open={props.open}
        onOpenChange={props.onOpenChange}
      />
      <Show when={error()}>
        {(error) => <ToolErrorCard tool="shell" error={error()} subtitle={props.message.command} />}
      </Show>
    </div>
  )
}
