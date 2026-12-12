import { For, Match, Show, Switch, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { Button } from "@mdevs/mai-ui/button"
import { uuid } from "@mdevs/mai-util/uuid"
import { createKeyed, usePlugin, usePanel, type MountedSession, type SessionScreen } from "@mdevs/mai-plugin/gui"
import type { TerminalModel } from "./model"
import { Terminal } from "./terminal"
import { focusTerminalById } from "./focus"
import type { TerminalQuoteTarget } from "./quote"
import {
  initialSurfaceState,
  surfaceAt,
  surfaceMounts,
  surfaceShown,
  transitionSurface,
  type SurfaceEvent,
} from "./surface-machine"

/**
 * The routed session's terminals. In the side region each terminal is its own strip tab and `tab` names the one to
 * show.
 */
export default function TerminalPanel(props: {
  model: TerminalModel
  session: MountedSession
  screen: SessionScreen
  tab: () => string
}) {
  const plugin = usePlugin()
  const frame = usePanel()
  const terminal = createMemo(() => props.model.load(props.session))
  const opened = frame.visible
  const present = frame.present
  const active = () => terminal().get(props.tab())?.id

  const failed = () => {
    const view = terminal().view()

    return view.type === "failed" ? view : undefined
  }

  // Selected output quotes into the composer of the screen showing this panel.
  const quote: TerminalQuoteTarget = {
    available: () => opened() && props.screen.composer.quotable(),
    add(text, anchor) {
      const composer = props.screen.composer
      const commentID = uuid()

      composer.attach({
        type: "quote",
        commentID,
        text,
        source: { label: plugin.t("quote.label"), icon: "terminal", subject: "the terminal" },
      })
      composer.focus(anchor ? commentID : undefined, { anchor })
    },
  }

  onCleanup(() => terminal().cancelFocus())

  const [surfaceState, setSurfaceState] = createSignal(initialSurfaceState)

  const dispatch = (event: SurfaceEvent) => {
    const previous = untrack(surfaceState)
    const next = transitionSurface(previous, event)

    if (next.state !== previous) setSurfaceState(next.state)
  }

  // Focuses the shown terminal once the panel is visible and a focus request names it.
  createKeyed(
    () => {
      const id = active()

      return opened() && id ? terminal().focusRequest(id) : undefined
    },
    (request) => {
      const id = untrack(active)

      const focusFrame = requestAnimationFrame(() => {
        if (!id || !opened() || active() !== id || terminal().focusRequest(id) !== request) return

        focusTerminalById(id)
        const input = document.getElementById(`terminal-wrapper-${id}`)?.querySelector("textarea")

        if (input === document.activeElement) terminal().consumeFocus(id)
      })

      onCleanup(() => cancelAnimationFrame(focusFrame))
    },
  )

  // Terminals whose tabs the user moved to another pane render there, so this pane lets their screens go.
  const elsewhere = createMemo(
    () => {
      const open = frame.open()

      return new Set(plugin.layout.stored(props.session).filter((id) => !open.includes(id)))
    },
    new Set<string>(),
    { equals: (previous, next) => previous.size === next.size && [...next].every((id) => previous.has(id)) },
  )

  // Mounts the terminals the session shows, and their sockets, through the surface machine.
  createKeyed(
    () => {
      const current = terminal()

      return {
        session: current.key,
        ready: current.view().type === "ready",
        connection: current.connection(),
        opened: opened(),
        active: active() ?? null,
        terminals: current.all(),
        elsewhere: elsewhere(),
      }
    },
    (current) =>
      dispatch({
        type: "sync",
        session: current.session,
        ready: current.ready,
        connection: current.connection,
        opened: current.opened,
        active: current.active,
        terminalIDs: current.terminals.map((info) => info.id),
        elsewhere: current.elsewhere,
      }),
    {
      equals: (previous, next) =>
        previous.session === next.session &&
        previous.ready === next.ready &&
        previous.connection === next.connection &&
        previous.opened === next.opened &&
        previous.active === next.active &&
        previous.terminals === next.terminals &&
        previous.elsewhere === next.elsewhere,
    },
  )

  const surfaces = () => (
    <div class="flex-1 min-h-0 relative">
      <For each={surfaceMounts(surfaceState())}>
        {(mount) => {
          // A mount stays in its session, so its server is the one it mounted with.
          const session = untrack(terminal)

          return (
            <Show when={surfaceAt(surfaceState(), mount)}>
              {(surface) => (
                <div
                  id={`terminal-wrapper-${surface().id}`}
                  class="absolute inset-0"
                  // Mod+W closes the selected terminal, so the one in use is selected when two panes show terminals.
                  onFocusIn={() => terminal().select(surface().id)}
                  onPointerDown={() => terminal().select(surface().id)}
                  classList={{ hidden: !present() || !surfaceShown(surfaceState(), surface()) }}
                >
                  <Terminal
                    ptyID={surface().id}
                    server={session.server()}
                    ghostty={props.model.ghostty}
                    quote={quote}
                    autoFocus={terminal().focusRequested(surface().id)}
                    onAutoFocus={() => terminal().consumeFocus(surface().id)}
                    onFailure={() => dispatch({ type: "surface.failed", mount })}
                    class="!px-[14px]"
                  />
                </div>
              )}
            </Show>
          )
        }}
      </For>
    </div>
  )

  return (
    <div id="terminal-panel" class="flex flex-col size-full">
      <Switch
        fallback={
          <div class="flex-1 flex items-center justify-center text-text-weak pointer-events-none">
            {plugin.t("loading")}
          </div>
        }
      >
        <Match when={failed()}>
          {(view) => (
            <div role="alert" class="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
              <div class="flex flex-col gap-1">
                <div class="text-13-regular text-text-strong">{plugin.t("list.failed")}</div>
                <div class="text-12-regular text-text-weak break-words">{view().error}</div>
              </div>
              <Button size="small" variant="outline" onClick={() => terminal().retry()}>
                {plugin.t("common.retry")}
              </Button>
            </div>
          )}
        </Match>
        <Match when={terminal().view().type === "unsupported"}>
          <div class="flex-1 flex items-center justify-center px-4 text-center text-text-weak pointer-events-none">
            {plugin.t("unavailable")}
          </div>
        </Match>
        <Match when={terminal().view().type === "ready"}>{surfaces()}</Match>
      </Switch>
    </div>
  )
}
