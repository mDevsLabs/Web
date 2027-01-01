// Keymap binding command lists and root provider tree for the TUI app.
import type { CliRenderer, ThemeMode } from "@opentui/core"
import type { MaiCodeClient } from "@mdevs/mai-client"
import { ErrorBoundary, type JSX } from "solid-js"
import type { OwnedClipboardService } from "./clipboard"
import { ErrorComponent } from "./component/error-component"
import { ThemeErrorToast } from "./component/theme-error-toast"
import { Config, ConfigProvider } from "./config"
import { ArgsProvider, type Args } from "./context/args"
import { AttentionProvider } from "./context/attention"
import { ClientMcp } from "./context/client-mcp"
import { ClientProvider, type ClientService } from "./context/client"
import { ClipboardProvider } from "./context/clipboard"
import { DataProvider } from "./context/data"
import { EditorContextProvider } from "./context/editor"
import { EpilogueProvider } from "./context/epilogue"
import { ExitProvider } from "./context/exit"
import { Keymap } from "./context/keymap"
import { LocalProvider } from "./context/local"
import { LocationProvider } from "./context/location"
import { LogProvider, type LogSink } from "./context/log"
import { MediaProvider } from "./context/media"
import { PanelProvider } from "./context/panel"
import { PermissionProvider } from "./context/permission"
import { PromptRefProvider } from "./context/prompt"
import { RouteProvider } from "./context/route"
import {
  TuiAppProvider,
  TuiLifecycleProvider,
  TuiPathsProvider,
  TuiStartupProvider,
  TuiTerminalEnvironmentProvider,
  type TuiApp,
} from "./context/runtime"
import { SessionTabsProvider } from "./context/session-tabs"
import { SessionTerminalsProvider } from "./context/session-terminals"
import { StorageProvider } from "./context/storage"
import { createThemeSource, ThemeProvider } from "./context/theme"
import { UpdateNotificationProvider, type UpdateSource } from "./context/update-notification"
import { PluginProvider, type PackageSource } from "./plugin/context"
import { FrecencyProvider } from "./prompt/frecency"
import { PromptHistoryProvider } from "./prompt/history"
import { PromptStashProvider } from "./prompt/stash"
import { DialogProvider } from "./ui/dialog"
import { ToastProvider } from "./ui/toast"
import { destroyRenderer } from "./util/renderer"
import type { SessionEpilogue } from "./util/presentation"

// Stopped while the media viewer is open: it shows one session's media, over that session.
export const appGlobalBindingCommands = ["session.list", "session.new", "open.menu"] as const

export const sessionTabBindingCommands = [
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

export const pinnedSessionBindingCommands = [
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

export const appBindingCommands = [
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

export function TuiAppProviders(props: {
  log: LogSink
  renderer: CliRenderer
  exit: {
    session: SessionEpilogue | undefined
    updatedVersion: string | undefined
    reason: unknown
    restart: boolean
  }
  app: TuiApp
  clipboard: OwnedClipboardService
  mode: ThemeMode
  global: { home: string; state: string; data: string; config: string }
  storageKey?: string
  finalizers: Set<() => Promise<void>>
  environment?: Readonly<Record<string, string>>
  localServer?: boolean
  args: Args
  config: Config.Resolved
  configService: Config.Interface
  api: MaiCodeClient
  url: string
  headers?: Record<string, string>
  service?: ClientService
  reconnectDelay?: number
  directory: string
  updater?: UpdateSource
  mediaDirectory: string
  packages: PackageSource
  pluginDirectories: string[]
  children: JSX.Element
}) {
  return (
    <LogProvider log={props.log}>
      <ExitProvider
        exit={(reason, opts) => {
          if (props.renderer.isDestroyed) return
          props.exit.reason = reason
          if (opts?.restart) props.exit.restart = true
          destroyRenderer(props.renderer)
        }}
      >
        <EpilogueProvider
          value={{
            session: (value) => (props.exit.session = value),
            updatedVersion: (version) => (props.exit.updatedVersion = version),
          }}
        >
          <TuiAppProvider value={props.app}>
            <ErrorBoundary
              fallback={(error, reset) => (
                <ClipboardProvider value={props.clipboard}>
                  <ErrorComponent error={error} reset={reset} mode={props.mode} />
                </ClipboardProvider>
              )}
            >
              <TuiPathsProvider
                value={{
                  cwd: process.cwd(),
                  home: props.global.home,
                  state: props.global.state,
                  worktree: props.global.data + "/worktree",
                }}
              >
                <StorageProvider serverKey={props.storageKey}>
                  <TuiLifecycleProvider
                    value={{
                      add(finalizer) {
                        props.finalizers.add(finalizer)
                        return () => props.finalizers.delete(finalizer)
                      },
                    }}
                  >
                    <TuiTerminalEnvironmentProvider
                      value={{
                        platform: process.platform,
                        variables: props.environment,
                        localServer: props.localServer,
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
                        <ClipboardProvider value={props.clipboard}>
                          <ArgsProvider {...props.args}>
                            <ConfigProvider
                              config={props.config}
                              service={props.configService}
                              options={{ terminalSuspend: process.platform !== "win32" }}
                            >
                              <Keymap.Provider>
                                <ToastProvider>
                                  <RouteProvider>
                                    <ClientProvider
                                      api={props.api}
                                      url={props.url}
                                      headers={props.headers}
                                      service={props.service}
                                      reconnectDelay={props.reconnectDelay}
                                    >
                                      <PermissionProvider>
                                        <DataProvider directory={props.directory}>
                                          <LocationProvider>
                                            <SessionTabsProvider>
                                              <SessionTerminalsProvider>
                                                <ThemeProvider
                                                  mode={props.mode}
                                                  source={createThemeSource(props.global.config)}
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
                                                                  <UpdateNotificationProvider updater={props.updater}>
                                                                    <PanelProvider>
                                                                      <MediaProvider directory={props.mediaDirectory}>
                                                                        <PluginProvider
                                                                          packages={props.packages}
                                                                          directories={props.pluginDirectories}
                                                                        >
                                                                          {props.children}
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
}
