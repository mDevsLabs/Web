import { existsSync } from "fs"
import path from "path"
import { render, useRenderer } from "@opentui/solid"
import { useTerminalDimensions } from "./util/terminal-dimensions"
import "./component/spinner-renderable"
import { Effect, Latch } from "effect"
import { Service, type Endpoint } from "@mdevs/mai-client/effect/service"
import { MaiCode, type SessionInfo } from "@mdevs/mai-client"
import { Global } from "@mdevs/mai-util/global"
import { noTimeoutFetch } from "@mdevs/mai-util/no-timeout-fetch"
import { ClipboardProvider, useClipboard } from "./context/clipboard"
import { LogProvider, type LogSink } from "./context/log"
import { ExitProvider, useExit } from "./context/exit"
import { EpilogueProvider } from "./context/epilogue"
import { epilogue, type SessionEpilogue } from "./util/presentation"
import { Selection } from "./util/selection"
import {
  CliRenderEvents,
  createCliRenderer,
  getTreeSitterClient,
  MouseButton,
  type CliRenderer,
  type CliRendererConfig,
  type ThemeMode,
} from "@opentui/core"
import { RouteProvider, useRoute } from "./context/route"
import {
  Switch,
  Match,
  createEffect,
  createMemo,
  ErrorBoundary,
  createSignal,
  onMount,
  onCleanup,
  batch,
  Show,
  on,
} from "solid-js"
import {
  TuiLifecycleProvider,
  TuiAppProvider,
  TuiPathsProvider,
  TuiStartupProvider,
  TuiTerminalEnvironmentProvider,
  useTuiApp,
  useTuiPaths,
  useTuiStartup,
  useTuiTerminalEnvironment,
  type TuiApp,
} from "./context/runtime"
import { DialogProvider, useDialog } from "./ui/dialog"
import { ErrorComponent } from "./component/error-component"
import { PluginRouteMissing } from "./component/plugin-route-missing"
import { EditorContextProvider } from "./context/editor"
import { useEvent } from "./context/event"
import { ClientProvider, useClient } from "./context/client"
import { StartupLoading } from "./component/startup-loading"
import { DevToolsBar } from "./component/devtools-bar"
import { Reconnecting } from "./component/reconnecting"
import { MigrationOverlay } from "./component/migration-overlay"
import { DataProvider, useData } from "./context/data"
import { SessionTabsProvider, useSessionTabs } from "./context/session-tabs"
import { LocationProvider, useLocation } from "./context/location"
import { LocalProvider, useLocal } from "./context/local"
import { PermissionProvider } from "./context/permission"
import { useConnected } from "./component/use-connected"
import { DialogHighlights } from "./component/dialog-highlights"
import { claim } from "./util/highlights"
import { moveOpenSession } from "./component/dialog-open"
import { SessionTabs } from "./component/session-tabs"
import { clampSessionTabsWidth, sessionTabsFitVertically, SESSION_SIDEBAR_WIDTH } from "./ui/layout"
import { createPaneResize } from "./ui/pane-resize"
import { PaneResizeHandle } from "./ui/pane-resize-handle"
import { clickedLink } from "./ui/link"
import { ThemeErrorToast } from "./component/theme-error-toast"
import { createThemeSource, ThemeProvider, useTheme, useThemes } from "./context/theme"
import { Home } from "./routes/home"
import { PromptHistoryProvider } from "./prompt/history"
import { FrecencyProvider } from "./prompt/frecency"
import { PromptStashProvider } from "./prompt/stash"
import { Toast, ToastProvider, useToast } from "./ui/toast"
import { isFallbackTitle } from "@mdevs/mai-util/session-title-fallback"
import * as Model from "./util/model"
import { ArgsProvider, useArgs, type Args } from "./context/args"
import { openUrl } from "@mdevs/mai-util/open"
import { PromptRefProvider, usePromptRef } from "./context/prompt"
import { Config, ConfigProvider, useConfig } from "./config"
import { UpdateNotificationProvider, useUpdateNotification, type UpdateSource } from "./context/update-notification"
import { PluginProvider, usePlugin, type PackageSource } from "./plugin/context"
import { localPluginDirectories } from "./plugin/discovery"
import { PluginRoute, Slot } from "./plugin/render"
import { Keymap } from "./context/keymap"

import { destroyRenderer, setTerminalTitle } from "./util/renderer"
import { cliErrorMessage, errorFormat } from "./util/error"
import { AttentionProvider } from "./context/attention"
import { StorageProvider, useStorage } from "./context/storage"
import { SessionTerminalsProvider } from "./context/session-terminals"
import { ClientMcp } from "./context/client-mcp"
import { PanelProvider, usePanel } from "./context/panel"
import { MediaHost, MediaProvider, useMedia } from "./context/media"
import { SessionFrame } from "./component/session-frame"
import { createTuiClipboard } from "./clipboard"

// Stopped while the media viewer is open: it shows one session's media, over that session.
import { createAppCommands } from "./app-commands"

const appGlobalBindingCommands = ["session.list", "session.new", "open.menu"] as const

const sessionTabBindingCommands = [
  "session.tab.next",
  "session.tab.previous",
  "session.tab.next_unread",
  "session.tab.previous_unread",
  "session.tab.close",
  "session.tab.reopen",
  "session.tab.select.1",
  "session.tab.select.2",
  "session.tab.select.3",
  "session.tab.select.4",
  "session.tab.select.5",
  "session.tab.select.6",
  "session.tab.select.7",
  "session.tab.select.8",
  "session.tab.select.9",
  "session.tab.select.10",
] as const

const pinnedSessionBindingCommands = [
  "session.quick_switch.1",
  "session.quick_switch.2",
  "session.quick_switch.3",
  "session.quick_switch.4",
  "session.quick_switch.5",
  "session.quick_switch.6",
  "session.quick_switch.7",
  "session.quick_switch.8",
  "session.quick_switch.9",
] as const

const appBindingCommands = [
  "command.palette.show",
  "model.list",
  "model.cycle_recent",
  "model.cycle_recent_reverse",
  "model.cycle_favorite",
  "model.cycle_favorite_reverse",
  "agent.list",
  "mcp.list",
  "usage.show",
  "agent.cycle",
  "agent.cycle.reverse",
  "variant.cycle",
  "variant.list",
  "provider.connect",
  "mai.settings",
  "mai.status",
  "mai.update",
  "service.restart",
  "location.reload",
  "mai.debug",
  "theme.switch",
  "theme.switch_mode",
  "theme.mode.lock",
  "help.show",
  "docs.open",
  "diff.open",
  "app.debug",
  "app.console",
  "terminal.title.toggle",
  "app.toggle.animations",
  "app.toggle.file_context",
  "app.toggle.diffwrap",
  "app.toggle.paste_summary",
] as const

export type TuiInput = {
  app: TuiApp
  server: {
    endpoint: Endpoint
    storageKey?: string
    local?: boolean
    service?: {
      reconnect: (signal: AbortSignal) => Promise<Endpoint>
      restart: () => Promise<void>
    }
  }
  args: Args
  config: Config.Interface
  updater?: UpdateSource
  packages: PackageSource
  environment?: Readonly<Record<string, string>>
  terminalHandoff?: () => Promise<
    | {
        readonly renderer: CliRenderer
        readonly mode: ThemeMode | null
        readonly complete: () => void
      }
    | undefined
  >
  reconnectDelay?: number
  log?: LogSink
}

export const run = Effect.fn("Tui.run")(function* (input: TuiInput) {
  const log = input.log ?? (() => {})
  const global = yield* Global.Service
  const config = Config.resolve(yield* Effect.tryPromise(() => input.config.get()), {
    terminalSuspend: process.platform !== "win32",
  })
  const headers = Service.headers(input.server.endpoint)
  const options = {
    baseUrl: input.server.endpoint.url,
    headers,
    fetch: noTimeoutFetch,
  }
  const api = MaiCode.make(options)
  const location = yield* Effect.tryPromise(() => api.file.list({ location: { directory: process.cwd() } })).pipe(
    Effect.map((response) => response.location),
    Effect.catch(() => Effect.tryPromise(() => api.location.get())),
  )
  const directory = location.directory
  const pluginDirectories = yield* Effect.promise(() => localPluginDirectories(process.cwd(), global.config))
  const mediaDirectory = path.join(global.cache, "media")
  const handoff = input.terminalHandoff ? yield* Effect.promise(input.terminalHandoff) : undefined
  const managed = input.server.service
  const service = managed
    ? {
        reconnect: async (signal: AbortSignal) => {
          const endpoint = await managed.reconnect(signal)
          const next = { baseUrl: endpoint.url, headers: Service.headers(endpoint), fetch: noTimeoutFetch }
          return { api: MaiCode.make(next), url: endpoint.url, headers: next.headers }
        },
        restart: managed.restart,
      }
    : undefined
  const exit = {
    session: undefined as SessionEpilogue | undefined,
    updatedVersion: undefined as string | undefined,
    reason: undefined as unknown,
    restart: false,
  }
  const result = yield* Effect.scoped(
    Effect.gen(function* () {
      const options = {
        externalOutputMode: "passthrough",
        targetFps: 60,
        gatherStats: false,
        exitOnCtrlC: false,
        useKittyKeyboard: {},
        autoFocus: false,
        openConsoleOnError: false,
        useMouse: config.mouse,
        // Kitty frames pass through files in TMPDIR, which on a disk costs writes; the runtime directory is in memory.
        environment: process.env.XDG_RUNTIME_DIR ? { TMPDIR: process.env.XDG_RUNTIME_DIR } : undefined,
        consoleOptions: {
          keyBindings: [{ name: "y", ctrl: true, action: "copy-selection" }],
        },
      } satisfies CliRendererConfig
      const renderer = yield* Effect.gen(function* () {
        if (handoff) {
          handoff.renderer.useMouse = options.useMouse
          return yield* Effect.acquireRelease(Effect.succeed(handoff.renderer), (renderer) =>
            Effect.promise(async () => {
              destroyRenderer(renderer)
              // closed rejects when the terminal is gone or the final flush times out; nothing is left to restore.
              await renderer.closed.catch(() => {})
            }),
          )
        }
        if (process.env.MAI_CODE_DRIVE) {
          const { Drive } = yield* Effect.promise(() => import("@mdevs/mai-simulation/frontend"))
          return yield* Drive.create(options, input.app.version)
        }
        return yield* Effect.acquireRelease(
          Effect.tryPromise({
            try: () => createCliRenderer(options),
            catch: (error) => (error instanceof Error ? error : new Error(String(error))),
          }),
          (renderer) =>
            Effect.promise(async () => {
              destroyRenderer(renderer)
              await renderer.closed.catch(() => {})
            }),
        )
      })
      // De nombreux panneaux et boîtes de dialogue TUI écoutent l'événement "resize" via useTerminalDimensions() :
      // 15 est insuffisant en session active et déclenche MaxListenersExceededWarning par-dessus l'interface.
      renderer.setMaxListeners(128)
      const clipboard = yield* Effect.acquireRelease(
        Effect.sync(() => createTuiClipboard(renderer)),
        (clipboard) =>
          Effect.tryPromise(() => clipboard.dispose()).pipe(
            Effect.catch((error) => Effect.sync(() => log("error", "Failed to dispose TUI clipboard", { error }))),
          ),
      )
      const finalizers = new Set<() => Promise<void>>()
      yield* Effect.addFinalizer(() =>
        Effect.promise(async () => {
          const results = await Promise.allSettled([...finalizers].reverse().map((finalizer) => finalizer()))
          results
            .filter((result): result is PromiseRejectedResult => result.status === "rejected")
            .forEach((result) => log("error", "Failed to dispose TUI resource", { error: result.reason }))
        }),
      )
      const shutdown = yield* Latch.make()
      const onSighup = () => destroyRenderer(renderer)
      yield* Effect.acquireRelease(
        Effect.sync(() => process.on("SIGHUP", onSighup)),
        () => Effect.sync(() => process.off("SIGHUP", onSighup)),
      )
      const onWarning = (warning: Error) => {
        log("warn", warning.name || "Warning", { message: warning.message, stack: warning.stack })
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => process.on("warning", onWarning)),
        () => Effect.sync(() => process.off("warning", onWarning)),
      )
      renderer.once("destroy", () => shutdown.openUnsafe())
      yield* Effect.tryPromise(async () => {
        const mode = handoff?.mode ?? (await renderer.waitForThemeMode(1000)) ?? "dark"
        if (renderer.isDestroyed) return

        await render(() => {
          return (
            <LogProvider log={log}>
              <ExitProvider
                exit={(reason, opts) => {
                  if (renderer.isDestroyed) return
                  exit.reason = reason
                  if (opts?.restart) exit.restart = true
                  destroyRenderer(renderer)
                }}
              >
                <EpilogueProvider
                  value={{
                    session: (value) => (exit.session = value),
                    updatedVersion: (version) => (exit.updatedVersion = version),
                  }}
                >
                  <TuiAppProvider value={input.app}>
                    <ErrorBoundary
                      fallback={(error, reset) => (
                        <ClipboardProvider value={clipboard}>
                          <ErrorComponent error={error} reset={reset} mode={mode} />
                        </ClipboardProvider>
                      )}
                    >
                      <TuiPathsProvider
                        value={{
                          cwd: process.cwd(),
                          home: global.home,
                          state: global.state,
                          worktree: global.data + "/worktree",
                        }}
                      >
                        <StorageProvider serverKey={input.server.storageKey}>
                          <TuiLifecycleProvider
                            value={{
                              add(finalizer) {
                                finalizers.add(finalizer)
                                return () => finalizers.delete(finalizer)
                              },
                            }}
                          >
                            <TuiTerminalEnvironmentProvider
                              value={{
                                platform: process.platform,
                                variables: input.environment,
                                localServer: input.server.local,
                              }}
                            >
                              <TuiStartupProvider
                                value={{
                                  initialRoute: process.env.MAI_CODE_STORY
                                    ? {
                                        type: "plugin",
                                        id: "mai.storybook",
                                        name: "storybook",
                                        // MAI_CODE_STORY=1 opens the index; any other value opens that story.
                                        data:
                                          process.env.MAI_CODE_STORY === "1"
                                            ? undefined
                                            : { story: process.env.MAI_CODE_STORY },
                                      }
                                    : process.env.MAI_CODE_ROUTE
                                      ? JSON.parse(process.env.MAI_CODE_ROUTE)
                                      : undefined,
                                  skipInitialLoading: Boolean(process.env.MAI_CODE_FAST_BOOT),
                                }}
                              >
                                <ClipboardProvider value={clipboard}>
                                  <ArgsProvider {...input.args}>
                                    <ConfigProvider
                                      config={config}
                                      service={input.config}
                                      options={{ terminalSuspend: process.platform !== "win32" }}
                                    >
                                      <Keymap.Provider>
                                        <ToastProvider>
                                          <RouteProvider>
                                            <ClientProvider
                                              api={api}
                                              url={input.server.endpoint.url}
                                              headers={headers}
                                              service={service}
                                              reconnectDelay={input.reconnectDelay}
                                            >
                                              <PermissionProvider>
                                                <DataProvider directory={directory}>
                                                  <LocationProvider>
                                                    <SessionTabsProvider>
                                                      <SessionTerminalsProvider>
                                                        <ThemeProvider
                                                          mode={mode}
                                                          source={createThemeSource(global.config)}
                                                        >
                                                          <ThemeErrorToast />
                                                          <ClientMcp />
                                                          <LocalProvider>
                                                            <PromptStashProvider>
                                                              <DialogProvider>
                                                                <FrecencyProvider>
                                                                  <PromptHistoryProvider>
                                                                    <PromptRefProvider>
                                                                      <EditorContextProvider>
                                                                        <AttentionProvider>
                                                                          <UpdateNotificationProvider
                                                                            updater={input.updater}
                                                                          >
                                                                            <PanelProvider>
                                                                              <MediaProvider directory={mediaDirectory}>
                                                                                <PluginProvider
                                                                                  packages={input.packages}
                                                                                  directories={pluginDirectories}
                                                                                >
                                                                                  <App />
                                                                                </PluginProvider>
                                                                              </MediaProvider>
                                                                            </PanelProvider>
                                                                          </UpdateNotificationProvider>
                                                                        </AttentionProvider>
                                                                      </EditorContextProvider>
                                                                    </PromptRefProvider>
                                                                  </PromptHistoryProvider>
                                                                </FrecencyProvider>
                                                              </DialogProvider>
                                                            </PromptStashProvider>
                                                          </LocalProvider>
                                                        </ThemeProvider>
                                                      </SessionTerminalsProvider>
                                                    </SessionTabsProvider>
                                                  </LocationProvider>
                                                </DataProvider>
                                              </PermissionProvider>
                                            </ClientProvider>
                                          </RouteProvider>
                                        </ToastProvider>
                                      </Keymap.Provider>
                                    </ConfigProvider>
                                  </ArgsProvider>
                                </ClipboardProvider>
                              </TuiStartupProvider>
                            </TuiTerminalEnvironmentProvider>
                          </TuiLifecycleProvider>
                        </StorageProvider>
                      </TuiPathsProvider>
                    </ErrorBoundary>
                  </TuiAppProvider>
                </EpilogueProvider>
              </ExitProvider>
            </LogProvider>
          )
        }, renderer)
        if (handoff) {
          renderer.once(CliRenderEvents.FRAME, handoff.complete)
          renderer.requestRender()
        }
      })
      yield* shutdown.await
      return {
        session: exit.session,
        updatedVersion: exit.updatedVersion,
        reason: exit.reason,
        restart: exit.restart,
      }
    }),
  )
  yield* Effect.sync(() => {
    if (result.reason !== undefined)
      process.stderr.write((cliErrorMessage(result.reason) ?? errorFormat(result.reason)) + "\n")
    if (!result.restart) {
      const text = epilogue({ session: result.session, updatedVersion: result.updatedVersion })
      if (text) process.stdout.write(text + "\n")
    }
  })
  return result
})

function App() {
  const app = useTuiApp()
  const startup = useTuiStartup()
  const config = useConfig()
  const devtools = createMemo(() => config.data.debug?.devtools ?? app.channel === "local")
  const route = useRoute()
  const dimensions = useTerminalDimensions()
  const renderer = useRenderer()
  const dialog = useDialog()
  const local = useLocal()
  const sessionTabs = useSessionTabs()
  const media = useMedia()
  const panels = usePanel()
  const keymap = Keymap.use()
  const event = useEvent()
  const client = useClient()
  const toast = useToast()
  const updater = useUpdateNotification()
  const theme = useTheme()
  const { mode, supports, setMode, locked, lock, unlock, afterPaint } = useThemes()
  const data = useData()
  const location = useLocation()
  const exit = useExit()
  const promptRef = usePromptRef()
  const plugins = usePlugin()
  const clipboard = useClipboard()
  const terminalEnvironment = useTuiTerminalEnvironment()
  let paletteTimer: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  // OpenTUI draws Markdown prose natively, so the first thought or code fence would start the tree-sitter worker
  // and load the markdown grammars itself. Do that once the first frame is out, off the main thread.
  const warmHighlighter = async () => {
    if (disposed) return
    const client = getTreeSitterClient()
    await client.initialize()
    for (const filetype of ["markdown", "markdown_inline"]) {
      if (disposed) return
      await client.preloadParser(filetype)
    }
  }
  const afterFrame = () => {
    // The native writer can still be flushing the frame when FRAME fires. Keep OSC probes behind visible app output.
    paletteTimer = setTimeout(() => {
      afterPaint()
      warmHighlighter().catch(() => {})
    }, 50)
  }
  onMount(() => renderer.once(CliRenderEvents.FRAME, afterFrame))
  onCleanup(() => {
    disposed = true
    renderer.off(CliRenderEvents.FRAME, afterFrame)
    if (paletteTimer) clearTimeout(paletteTimer)
  })
  createEffect(() => {
    if (client.connection.status() !== "connected") return
    if (route.data.type !== "session") return
    const session = data.session.get(route.data.sessionID)
    if (!session) return
    if (data.session.creating(session.id)) return
    if (terminalEnvironment.variables === undefined) return
    void client.api.session
      .environment({ sessionID: session.id, variables: terminalEnvironment.variables })
      .catch(toast.error)
  })
  const [layout, updateLayout] = useStorage().store<{ verticalTabsWidth?: number }>("layout", {
    initial: { verticalTabsWidth: SESSION_SIDEBAR_WIDTH },
  })
  const tabsResize = createPaneResize({
    value: () => layout.verticalTabsWidth ?? SESSION_SIDEBAR_WIDTH,
    defaultValue: () => SESSION_SIDEBAR_WIDTH,
    clamp: (width) => clampSessionTabsWidth(width, dimensions().width),
    fromMouse: (event) => event.x + 1,
    contains: (event, width) => event.x >= width - 1 && event.x <= width,
    onCommit: (width) => {
      void updateLayout((draft) => {
        draft.verticalTabsWidth = width
      }).catch((error) => console.error("Failed to persist TUI layout", error))
    },
  })
  const [openSessions, setOpenSessions] = createSignal<SessionInfo[]>([])
  // Toast once when an MCP server enters a failed or needs-auth state so the user knows to act,
  // without having to open the status panel. Tracking the last alerted status avoids re-toasting
  // the same problem on every refresh while still re-alerting if the state changes.
  const mcpAlerted: Record<string, string> = {}
  createEffect(() => {
    for (const server of data.location.mcp.server.list() ?? []) {
      const status = server.status
      if (status.status !== "failed" && status.status !== "needs_auth") {
        delete mcpAlerted[server.name]
        continue
      }
      if (mcpAlerted[server.name] === status.status) continue
      mcpAlerted[server.name] = status.status
      if (status.status === "needs_auth")
        toast.show({
          variant: "warning",
          title: "Le serveur MCP requiert une authentification",
          message: `Connectez « ${server.name} » pour utiliser ses outils.`,
          action: { label: "Ouvrir les serveurs MCP", run: () => keymap.dispatch("mcp.list") },
        })
      else
        toast.show({
          variant: "error",
          title: `Échec du serveur MCP : ${server.name}`,
          message: "Exécutez /mcps pour voir les détails.",
          action: { label: "Ouvrir les serveurs MCP", run: () => keymap.dispatch("mcp.list") },
        })
    }
  })

  const copyOnSelectEnabled = () =>
    (config.data.terminal?.copy ?? (process.platform === "win32" ? "manual" : "select")) === "select"

  // Selection copy/dismiss must precede both app bindings and the terminal pane's raw key forwarding.
  const offSelectionKeys = keymap.intercept(
    "key",
    ({ event }) => {
      Selection.handleSelectionKey(renderer, toast, event, clipboard, copyOnSelectEnabled())
    },
    { priority: 101 },
  )
  onCleanup(() => {
    offSelectionKeys()
  })

  // Wire up console copy-to-clipboard via opentui's onCopySelection callback
  renderer.console.onCopySelection = async (text: string) => {
    if (!text || text.length === 0) return

    await clipboard
      .write(text)
      .then(() => toast.show({ message: "Copié dans le presse-papiers", variant: "info" }))
      .catch(toast.error)

    renderer.clearSelection()
  }
  const args = useArgs()
  // Explicit --session (existing or new) takes precedence over --continue.
  const shouldContinue = Boolean(args.continue && !args.sessionID && !args.newSessionID)
  const startupText = args.sessionID || shouldContinue ? args.takePrompt() : undefined
  const startupPrompt = startupText ? { text: startupText, files: [], agents: [], pasted: [] } : undefined
  // Only --fork with --session, or --continue without an explicit --session, waits on the server before mounting.
  const [resolving, setResolving] = createSignal(Boolean(args.sessionID ? args.fork : shouldContinue))
  const finishStartup = (sessionID?: string) => {
    batch(() => {
      route.navigate(
        sessionID
          ? { type: "session", sessionID, prompt: startupPrompt }
          : startupPrompt
            ? { type: "home", prompt: startupPrompt }
            : { type: "home" },
      )
      setResolving(false)
    })
  }
  const failStartup = (error: unknown) => {
    if (disposed) return
    toast.error(error)
    finishStartup()
  }
  const terminalTitleEnabled = () => config.data.terminal?.title ?? true
  const pasteSummaryEnabled = () => config.data.prompt?.paste !== "full"
  const tabsVertical = () =>
    config.data.tabs.layout === "vertical" && sessionTabsFitVertically(dimensions().width, tabsResize.size())
  const tabsAvailable = () =>
    !resolving() && sessionTabs.enabled() && sessionTabs.tabs().length > 0 && route.data.type !== "plugin"
  const fullscreenPanel = () =>
    route.data.type === "session" &&
    panels.current()?.sessionID === route.data.sessionID &&
    panels.presentation() === "fullscreen"
  const tabsVisible = () => tabsAvailable() && !fullscreenPanel()
  const verticalTabsVisible = () => tabsVisible() && tabsVertical()

  // Measure the prospective split layout, even while full-screen hides the tabs.
  createEffect(() => panels.setWidth(dimensions().width - (tabsAvailable() && tabsVertical() ? tabsResize.size() : 0)))
  createEffect(() => {
    const current = panels.current()
    if (!current || (route.data.type === "session" && route.data.sessionID === current.sessionID)) return
    panels.close()
  })

  createEffect(() => {
    renderer.useMouse = config.data.mouse
  })

  let active: { id: string; title?: string } | undefined
  // Update terminal window title based on current route and session
  createEffect(() => {
    const session = route.data.type === "session" ? data.session.get(route.data.sessionID) : undefined
    if (session) active = { id: session.id, title: session.title }
    if (!terminalTitleEnabled()) return

    if (route.data.type === "home") {
      setTerminalTitle(renderer, "mAICLI")
      return
    }

    if (route.data.type === "session") {
      const title = session?.title
      if (!title || isFallbackTitle(title)) {
        setTerminalTitle(renderer, "mAICLI")
        return
      }

      setTerminalTitle(renderer, `mAICLI | ${title.length > 40 ? title.slice(0, 37) + "…" : title}`)
      return
    }

    if (route.data.type === "plugin") {
      setTerminalTitle(renderer, `OC | ${route.data.name}`)
    }
  })

  onMount(() => {
    batch(() => {
      if (args.agent) local.agent.set(args.agent)
      if (args.model) {
        const { providerID, modelID } = Model.parse(args.model)
        if (!providerID || !modelID) {
          toast.show({
            variant: "warning",
            message: `Format de modèle invalide : ${args.model}`,
            duration: 3000,
          })
        }
        if (providerID && modelID) local.model.set({ providerID, modelID }, { recent: true })
      }
      if (args.sessionID && !args.fork) {
        route.navigate({
          type: "session",
          sessionID: args.sessionID,
          prompt: startupPrompt,
        })
      }
    })
  })

  let continued = false
  createEffect(() => {
    if (continued || !shouldContinue) return
    continued = true
    const location = data.location.default()
    void client.api.session
      .list({
        limit: 1,
        order: "desc",
        parentID: null,
        archived: false,
        directory: location.directory,
      })
      .then((response) => {
        if (disposed) return
        const match = response.data[0]?.id
        if (!match) {
          finishStartup()
          return
        }
        if (!args.fork) {
          finishStartup(match)
          return
        }
        void client.api.session
          .fork({ sessionID: match })
          .then((result) => {
            if (disposed) return
            finishStartup(result.id)
          })
          .catch(failStartup)
      })
      .catch(failStartup)
  })

  // Handle --session with --fork once.
  let forked = false
  createEffect(() => {
    if (forked || !args.sessionID || !args.fork) return
    forked = true
    void client.api.session
      .fork({ sessionID: args.sessionID })
      .then((result) => {
        if (disposed) return
        finishStartup(result.id)
      })
      .catch(failStartup)
  })

  // Opens the release highlights once after an update, but only into an idle home screen during startup.
  const storage = useStorage()
  const paths = useTuiPaths()
  let highlighted = false
  createEffect(() => {
    if (highlighted || !plugins.ready() || client.connection.status() !== "connected") return
    highlighted = true
    const items = app.highlights ?? []
    if (config.data.highlights === false) return
    if (route.data.type !== "home" || dialog.stack.length > 0 || promptRef.current?.current.text) return
    if (args.prompt || args.continue || args.sessionID || args.newSessionID) return
    if (process.env.MAI_CODE_DRIVE || process.env.MAI_CODE_STORY || process.env.MAI_CODE_ROUTE) return
    void claim(storage, {
      version: app.version,
      count: items.length,
      history: existsSync(path.join(paths.state, "prompt-history.jsonl")),
    })
      .then((show) => {
        if (show && dialog.stack.length === 0)
          dialog.replace(() => <DialogHighlights version={app.version} items={items} />)
      })
      .catch(toast.error)
  })

  const connected = useConnected()
  const [maiSignedIn, setMaiSignedIn] = createSignal(false)

  const refreshMaiAuthStatus = async () => {
    const base = (client.url ?? "").replace(/\/+$/, "")
    if (!base) return
    try {
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/status`, { headers })
      if (!res.ok) return
      const body = (await res.json().catch(() => null)) as { authenticated?: unknown } | null
      if (typeof body?.authenticated === "boolean") {
        setMaiSignedIn(body.authenticated)
      }
    } catch {
      // Serveur indisponible ou endpoint absent dans un test isolé : état inchangé.
    }
  }

  const logoutMaiAccount = async () => {
    const base = (client.url ?? "").replace(/\/+$/, "")
    if (!base) {
      toast.show({ variant: "error", message: "Serveur local mAI indisponible." })
      return
    }
    try {
      const headers = new Headers(client.headers)
      headers.set("Accept", "application/json")
      const res = await fetch(`${base}/mai-auth/logout`, { method: "POST", headers })
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
      if (!res.ok || body.ok === false) {
        toast.show({
          variant: "error",
          message: body.message ?? "Impossible de terminer la déconnexion sur le serveur mAI.",
        })
        return
      }
      const loc = location.ref ?? data.location.default()
      await client.api.location.reload().catch(() => undefined)
      data.location.model.invalidate(loc)
      data.location.provider.invalidate(loc)
      data.location.mcp.server.invalidate(loc)
      data.location.mcp.resource.invalidate(loc)
      data.location.skill.invalidate(loc)
      await Promise.all([
        data.location.model.sync(loc),
        data.location.provider.sync(loc),
        data.location.mcp.server.sync(loc),
        data.location.mcp.resource.sync(loc),
        data.location.skill.sync(loc),
      ]).catch(() => undefined)
      setMaiSignedIn(false)
      toast.show({ variant: "info", message: "Déconnecté de mAI" })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      toast.show({ variant: "error", message: `Erreur lors de la déconnexion : ${msg}` })
    }
  }

  onMount(() => {
    void refreshMaiAuthStatus()
  })

  createEffect(() => {
    connected()
    void refreshMaiAuthStatus()
  })

  const appCommands = createAppCommands({
    app,
    config,
    route,
    renderer,
    dialog,
    local,
    sessionTabs,
    panels,
    client,
    toast,
    updater,
    theme,
    mode,
    supports,
    setMode,
    locked,
    lock,
    unlock,
    data,
    location,
    exit,
    promptRef,
    clipboard,
    openSessions,
    setOpenSessions,
    connected,
    maiSignedIn,
    setMaiSignedIn,
    refreshMaiAuthStatus,
    logoutMaiAccount,
    terminalTitleEnabled,
    pasteSummaryEnabled,
  })

  Keymap.createLayer(() => ({
    mode: "global",
    commands: appCommands(),
  }))

  Keymap.createLayer(() => ({
    bindings: appBindingCommands,
  }))

  Keymap.createLayer(() => ({
    mode: "global",
    bindings: ["terminal.suspend"],
  }))

  Keymap.createLayer(() => ({
    mode: "global",
    enabled: () => !media.viewer(),
    bindings: appGlobalBindingCommands,
  }))

  Keymap.createLayer(() => ({
    mode: "global",
    enabled: () => sessionTabs.enabled() && !media.viewer(),
    bindings: sessionTabBindingCommands,
  }))

  Keymap.createLayer(() => ({
    mode: "global",
    enabled: () => !sessionTabs.enabled() && !media.viewer(),
    bindings: pinnedSessionBindingCommands,
  }))

  // A route change, however it comes, closes the viewer over the session it left.
  createEffect(
    on(
      () => (route.data.type === "session" ? route.data.sessionID : route.data.type),
      () => media.closeViewer(),
      { defer: true },
    ),
  )

  Keymap.createLayer(() => ({
    enabled: () => {
      const current = promptRef.current
      if (!current?.focused) return true
      return current.current.text === ""
    },
    bindings: ["app.exit"],
  }))

  event.on("tui.command.execute", (evt, { directory }) => {
    if (directory !== (location.current?.directory ?? data.location.default().directory)) return
    keymap.dispatch(evt.data.command)
  })

  event.on("tui.toast.show", (evt, { directory }) => {
    if (directory !== (location.current?.directory ?? data.location.default().directory)) return
    toast.show({
      title: evt.data.title,
      message: evt.data.message,
      variant: evt.data.variant,
      duration: evt.data.duration ?? undefined,
    })
  })

  event.on("tui.session.select", (evt, { directory }) => {
    if (directory !== (location.current?.directory ?? data.location.default().directory)) return
    route.navigate({
      type: "session",
      sessionID: evt.data.sessionID,
    })
  })

  event.on("session.moved", (evt) => {
    setOpenSessions((sessions) =>
      sessions.map((session) => (session.id !== evt.data.sessionID ? session : moveOpenSession(session, evt))),
    )
  })

  event.on("session.deleted", (evt) => {
    setOpenSessions((sessions) => sessions.filter((session) => session.id !== evt.data.sessionID))
    if (route.data.type === "session" && route.data.sessionID === evt.data.sessionID) {
      const title = active?.id === evt.data.sessionID ? active.title : undefined
      route.navigate({ type: "home" })
      toast.show({
        variant: "info",
        message: title ? `La session « ${title} » a été supprimée` : "La session active a été supprimée",
      })
    }
  })

  // Suppress the full-screen overlay for transient startup and event-stream retry states.
  // Initial connection gets a longer grace period; retries surface more quickly.
  const [showReconnecting, setShowReconnecting] = createSignal(false)
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  createEffect(() => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = undefined
    }
    const status = client.connection.status()
    if (status === "connected") {
      setShowReconnecting(false)
      return
    }
    reconnectTimer = setTimeout(
      () => {
        reconnectTimer = undefined
        setShowReconnecting(true)
      },
      status === "reconnecting" ? 1000 : 5000,
    ).unref()
  })
  onCleanup(() => {
    if (reconnectTimer) clearTimeout(reconnectTimer)
  })

  return (
    <box
      width={dimensions().width}
      height={dimensions().height}
      flexDirection="column"
      backgroundColor={theme.background.base}
      onMouseDown={(evt) => {
        if (copyOnSelectEnabled()) return
        if (evt.button !== MouseButton.RIGHT) return

        if (!Selection.copy(renderer, toast, clipboard)) return
        evt.preventDefault()
        evt.stopPropagation()
      }}
      onMouseUp={(event) => {
        const url = clickedLink(renderer, event)
        if (url) return void openUrl(url).catch(toast.error)
        if (copyOnSelectEnabled()) Selection.copyOnSelectRelease(event, renderer, toast, clipboard)
      }}
    >
      <box
        flexGrow={1}
        minHeight={0}
        flexDirection="row"
        position="relative"
        onMouseDrag={tabsResize.onMouseDrag}
        onMouseDragEnd={tabsResize.onMouseDragEnd}
        onMouseUp={tabsResize.onMouseUp}
      >
        <Show when={verticalTabsVisible()}>
          <SessionTabs orientation="vertical" width={tabsResize.size()} />
        </Show>
        <box flexGrow={1} minWidth={0} flexDirection="column">
          <Show when={plugins.ready() && !resolving()}>
            <box flexGrow={1} minHeight={0} flexDirection="column">
              <Show when={tabsVisible() && !tabsVertical()}>
                <SessionTabs />
              </Show>
              <Switch>
                <Match when={route.data.type === "home"}>
                  <Home />
                </Match>
                <Match when={route.data.type === "session"}>
                  <Show when={route.data.type === "session" ? route.data.sessionID : undefined} keyed>
                    {(sessionID) => (
                      <SessionFrame
                        sessionID={sessionID}
                        verticalTabsWidth={verticalTabsVisible() ? tabsResize.size() : 0}
                      />
                    )}
                  </Show>
                </Match>
                <Match when={route.data.type === "plugin"}>
                  <PluginRoute
                    fallback={(id, name) => (
                      <PluginRouteMissing id={id} name={name} onHome={() => route.navigate({ type: "home" })} />
                    )}
                  />
                </Match>
              </Switch>
            </box>
            <Slot path="app" />
          </Show>
        </box>
        <Show when={verticalTabsVisible()}>
          <PaneResizeHandle resize={tabsResize} left={tabsResize.size() - 1} />
        </Show>
      </box>
      <Show when={devtools() && !(route.data.type === "plugin" && route.data.id === "mai.stats")}>
        <DevToolsBar />
      </Show>
      <Show when={!startup.skipInitialLoading}>
        <StartupLoading
          ready={() => plugins.ready() && !resolving()}
          label={() => (plugins.ready() ? "Loading session…" : "Loading plugins…")}
        />
      </Show>
      <Show when={showReconnecting()}>
        <Reconnecting managed={client.restart !== undefined} />
      </Show>
      <MediaHost />
      <MigrationOverlay />
      <Toast />
    </box>
  )
}
