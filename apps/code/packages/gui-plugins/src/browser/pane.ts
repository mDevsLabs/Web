import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import { MaiCode } from "@mdevs/mai-client/effect"
import { SessionID } from "@mdevs/mai-schema/session-id"
import electron, { type BrowserWindow } from "electron"
import { Cause, Deferred, Effect, Option, Queue, Schedule, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { BuiltinMainStorage } from "@mdevs/mai-plugin/gui/builtin"
import type { Embeds, Log, Persisted, ServerEndpoints, Windows } from "@mdevs/mai-plugin/gui/main"
import { type BrowserPage, type Shared } from "./chromium"
import { browserFailure, PageEndedError, pageReports } from "./errors"
import { createBrowserNetwork, createDirectNetwork } from "./network"
import { destinationOrigin, normalizeURL, refusal } from "./policy"
import type { Profile } from "./profile"
import { createRefs } from "./refs"
import type { FindAction, PaneEvent, PromptAnswer, Viewport } from "./ipc"
import { createPageFind } from "./page-find"
import { exitCodeFields } from "./page-log"
import {
  attachmentFailure,
  createPaneState,
  decodeControl,
  decodeControlHeader,
  isPaneDisposed,
  resolveControlFrame,
  selectBinding,
  selectFileRoots,
  selectTabSlot,
  type AttachmentOutcome,
} from "./pane-machine"
import { createBrowserRestoreStore, restoredActivity } from "./restore"
import { createPasskeyGroups } from "./passkey-groups"
import { guardSession } from "./session-guard"
import type { SitePermissions } from "./site-permissions"
import type { SystemMedia } from "./system-media"
import { workspaceFile, type WorkspaceSource } from "./workspace-file"
import { workspacePages } from "./workspace-pages"
import { FileVerificationError } from "./file-verification"
import type { HandlePath } from "./disk"
import { createPreviews } from "./profile/previews"
import { pluginTabs } from "./plugin-tabs"
import { remotePreview } from "./remote-preview"
import { artifactPages } from "./artifact-preview"
import { invalidReply, wireOutcome, wireState } from "./wire"

import {
  type Target,
  type Handle,
  type PaneMachine,
  MEMORY_SAMPLE_MS,
  makePaneRuntime,
  createBrowserPaneOps,
} from "./pane-ops"

export type Pane = ReturnType<typeof createBrowserPane>

export function createBrowserPane(input: {
  readonly windows: Windows
  readonly t: (key: string) => string
  readonly serverEndpoints: ServerEndpoints
  readonly storage: BuiltinMainStorage
  /** The declared store of reserved element refs. */
  readonly refs: Persisted<number, number>
  readonly embeds: Embeds
  /** The desktop browser's one profile: cookies, site data and extensions for every session. */
  readonly profile: Profile
  /** The permission decisions the user kept for sites. */
  readonly sites: SitePermissions
  /** The system's camera and microphone setting, and its prompt. */
  readonly system: SystemMedia
  /** Whether the build offers the device toolbar. */
  readonly toolbar: boolean
  /** How long a page's `navigate` command waits for its load; `NAVIGATION_DEADLINE_MS` unless given. */
  readonly navigationDeadlineMs?: number
  /** The plugin instance's file verifier, for workspace files. */
  readonly verifier: HandlePath
  /** The desktop log, which hears why a page ended or stalled (page-log.ts). */
  readonly log: Log
  readonly emit: (window: number, value: { readonly binding: string; readonly event: PaneEvent }) => void
}) {
  const machine: PaneMachine = { state: createPaneState() }
  const handles = new Map<string, Handle>()
  // Rebind may restore the same tabs. Close rights stay in memory and never move to another window or session.
  const owners = new WeakMap<BrowserWindow, Map<string, Pick<Handle, "pluginTabs" | "background">>>()
  // Release each tab's registration with the profile's extensions.
  const grants = new WeakMap<BrowserPage, () => void>()
  const searches = new WeakMap<BrowserPage, ReturnType<typeof createPageFind>>()
  // A second click can arrive before even about:blank has committed in the first click's new tab.
  const openingFiles = new WeakMap<BrowserPage, string>()
  const restore = createBrowserRestoreStore(input.storage)
  const shared: Shared = { ref: createRefs(input.refs) }
  // Page disposals in flight. Finishing a trace or CPU profile can hold a page open, and the pane's own disposal waits
  // for them so a replacement never starts beside old pages still recording.
  const releasing = new Set<Promise<void>>()
  const disposals = new WeakMap<BrowserPage, Promise<void>>()
  // Keep long-lived RPC requests off Chromium's shared HTTP connection pool.
  const runtime = makePaneRuntime()
  // Each page's download handler by its web contents ID. The profile guards its own session and owns this map; a remote
  // server's partition gets its own guard at registration, handing downloads to the same map.
  const downloads = input.profile.downloads
  // Warnings about Electron internals a page relies on, each logged once for the pane.
  const warned = new Set<string>()

  const livePages = () => Array.from(handles.values()).flatMap((handle) => Array.from(handle.pages.values()))

  // The GPU, network and utility processes take pages down without a renderer of theirs ending. A clean exit is a
  // helper that finished.
  const childGone = (_event: Electron.Event, details: Electron.Details) => {
    if (details.reason === "clean-exit") return
    input.log.write("error", "browser child process gone", {
      type: details.type,
      name: details.name,
      service: details.serviceName,
      reason: details.reason,
      ...exitCodeFields(details.exitCode),
      pages: livePages().length,
    })
  }

  electron.app.on("child-process-gone", childGone)

  // Electron lists a process's memory only while it runs, so a page that ends reports what was last seen here.
  const sampling = setInterval(() => {
    const pages = livePages()

    if (!pages.length) return
    const metrics = electron.app.getAppMetrics()
    pages.forEach((page) => page.sampleMemory(metrics))
  }, MEMORY_SAMPLE_MS)

  sampling.unref()

  const { dispatch, dispatchBinding, owned, emit, inventory, pagePolicy, page, load, create, execute } =
    createBrowserPaneOps({
      input,
      machine,
      handles,
      owners,
      grants,
      searches,
      openingFiles,
      restore,
      shared,
      releasing,
      disposals,
      runtime,
      downloads,
      warned,
    })

  return {
    /**
     * The app menu's hard reload, offered while a pane of the window has a tab in front. It goes to the window, which
     * runs it on the pane it shows through `command`, so it is the person's command there and reaches a failed page.
     */
    menuReload(window: number | undefined) {
      const bindings = Array.from(handles).flatMap(([binding, handle]) =>
        handle.window === window && inventory(binding).focusedTabID ? [binding] : [],
      )

      return bindings.length ? () => bindings.forEach((binding) => emit(binding, { type: "hardReload" })) : undefined
    },
    async register(window: number, binding: string, target: Target) {
      const server = input.serverEndpoints.get(target.server)

      if (isPaneDisposed(machine.state) || !server || !destinationOrigin(server.url))
        throw new Error("browser.pane.registration.invalid")

      const win = input.windows.get(window)

      if (!win || selectBinding(machine.state, binding) || handles.has(binding))
        throw new Error("browser.pane.owner.invalid")

      if (win.isDestroyed() || win.webContents.isDestroyed()) throw new Error("browser.pane.owner.unavailable")
      const sessionID = SessionID.make(target.session)
      const storageKey = `${target.server}\n${sessionID}`
      const saved = restore.load(storageKey)
      // A server on this machine reaches the same network as this desktop, so its pages browse in the profile. Another
      // server's pages need its network through a proxy, which Chromium sets per partition.
      const shared = server.sameMachine
      const partition = shared ? input.profile.partition : `mai-browser-${crypto.randomUUID()}`

      const remote = shared ? undefined : electron.session.fromPartition(partition)
      const abort = new AbortController()
      const previews = remote ? createPreviews(remote, abort.signal, input.verifier) : input.profile.previews
      const unguard = remote ? guardSession(remote, downloads, input.profile.permissions) : () => undefined

      const closed = () => dispatchBinding(binding, { type: "owner.closed" })

      const navigate = (event: Electron.Event<{ isMainFrame: boolean; isSameDocument: boolean }>) => {
        if (event.isMainFrame && !event.isSameDocument) closed()
      }

      win.webContents.once("destroyed", closed)
      win.webContents.on("did-start-navigation", navigate)

      const scopes = owners.get(win) ?? new Map<string, Pick<Handle, "pluginTabs" | "background">>()
      const rights = scopes.get(storageKey) ?? { pluginTabs: pluginTabs(), background: new Set<Browser.TabID>() }
      scopes.set(storageKey, rights)
      owners.set(win, scopes)

      const handle: Handle = {
        previewFailure: previews.failure,
        window,
        win,
        session: sessionID,
        partition,
        shared,
        abort,
        registered: Promise.withResolvers(),
        cleanup: () => {
          unguard()

          if (win.isDestroyed()) return
          win.webContents.off("destroyed", closed)
          win.webContents.off("did-start-navigation", navigate)
        },
        pages: new Map(),
        activity: restoredActivity(saved),
        ...rights,
        passkeys: createPasskeyGroups(),
        storageKey,
        requests: new Map(),
      }

      handles.set(binding, handle)
      dispatch({
        type: "registered",
        binding,
        window,
        storageKey,
        restore: target.restore,
        saved,
      })
      void runtime
        .runPromise(
          Effect.gen(function* () {
            const http = yield* HttpClient.HttpClient

            // The renderer never holds the managed sidecar's password; Node requests bypass
            // the webRequest header injection, so the host resolves the credential here in main.
            const client = yield* MaiCode.make({ baseUrl: server.url }).pipe(
              Effect.provideService(
                HttpClient.HttpClient,
                Object.keys(server.headers).length
                  ? HttpClient.mapRequest(http, HttpClientRequest.setHeaders(server.headers))
                  : http,
              ),
            )

            const session = yield* client.session.get({ sessionID })

            // The agent can already read this workspace, so showing its files adds no access. A forwarded or explicit
            // loopback server does not share this machine's disk.
            const builtin = server.id === "sidecar"
            const fileRoots = builtin ? [session.location.directory] : []

            const options = {
              location: { directory: session.location.directory, workspace: session.location.workspaceID },
            }

            const attachment = { sessionID, connectionID: crypto.randomUUID() }
            const rpc = client.rpc(Browser.Definition)

            const source: WorkspaceSource = builtin
              ? { type: "local", roots: () => selectFileRoots(machine.state, binding) }
              : remotePreview(server, sessionID, options.location, abort.signal)

            handle.source = source
            handle.artifacts = () => artifactPages(previews, server, session.location.directory, abort.signal)
            handle.workspace = () =>
              workspacePages(previews, input.verifier, session.location.directory, source, abort.signal)

            if (shared) handle.network = createDirectNetwork(input.profile.session)

            if (!shared) {
              handle.network = yield* createBrowserNetwork({
                server,
                rpc,
                attachment,
                location: options.location,
                partition,
                log: (level, message, data) => input.log.write(level, message, { session: handle.session, ...data }),
              })

              // Only when the user chose to share sign-ins with remote servers do they carry over, both ways, so a page
              // of a remote server is signed in where the profile is; otherwise `link` leaves the partition apart.
              // The attachment does not wait for the first copy of the sign-ins: only a page that is about to load
              // does (`signedIn`). A registration that ends, for any reason, ends its copy with the scope.
              const linked = yield* Effect.acquireRelease(
                Effect.sync(() => input.profile.link(electron.session.fromPartition(partition))),
                (link) => Effect.sync(link.unlink),
              )

              handle.signedIn = linked.signedIn
            }

            const connected = yield* Deferred.make<void>()
            const outbound = yield* Queue.unbounded<Effect.Effect<void>>()

            // A send that fails because the server already replaced or closed this attachment must
            // not decide the close reason; only the attach call's outcome does.
            const send = (effect: Effect.Effect<unknown, unknown>) =>
              Queue.offerUnsafe(
                outbound,
                effect.pipe(Effect.catchCause((cause) => Effect.logWarning("Browser send failed", cause))),
              )

            const reply = (requestID: string, outcome: Browser.Outcome) =>
              send(
                rpc.result({ ...attachment, requestID, outcome: wireOutcome(outcome) }, options).pipe(
                  // An older server can reject a locally valid result. Settle the same request, never rerun it.
                  Effect.catchIf(
                    (error) => Schema.isSchemaError(error) || ("type" in error && error.type === "rpc.invalid_input"),
                    () => rpc.result({ ...attachment, requestID, outcome: invalidReply }, options),
                  ),
                ),
              )

            // The window hears every event at once; it never waits on the server, which can stall for
            // hundreds of milliseconds while it serves the page's own traffic. The server's copy of the
            // inventory resolves every tab ID, so a state is retried until it arrives or the attachment
            // ends; the results queued behind it then never name a tab the server lacks. "unavailable"
            // means the server already dropped this attachment, which attach reports.
            handle.sendState = (inventory) => {
              const state = wireState(inventory)

              if (!state) return send(Effect.logWarning("Browser state is not a valid wire inventory"))
              send(
                rpc.state({ ...attachment, state }, options).pipe(
                  Effect.retry({
                    while: (error) =>
                      !Schema.isSchemaError(error) &&
                      !("type" in error && ["unavailable", "rpc.invalid_input"].includes(error.type)),
                    schedule: Schedule.min([Schedule.exponential("250 millis"), Schedule.spaced("10 seconds")]),
                  }),
                ),
              )
            }

            const run = (requestID: string, abort: AbortController) =>
              rpc.command({ ...attachment, requestID }, options).pipe(
                Effect.flatMap((command) =>
                  Effect.promise(async () => {
                    if ("tabID" in command.action)
                      dispatchBinding(binding, { type: "request.targeted", requestID, tabID: command.action.tabID })
                    reply(
                      requestID,
                      await execute(binding, command, abort.signal, "agent").then(
                        (result) => ({ type: "success" as const, result }),
                        // A command stopped because its tab's page ended hears why, not that it was cancelled.
                        (cause: unknown) =>
                          browserFailure(
                            command.action,
                            abort.signal.reason instanceof PageEndedError ? abort.signal.reason : cause,
                          ),
                      ),
                    )
                  }),
                ),
                Effect.ensuring(
                  Effect.sync(() => {
                    handle.requests.delete(requestID)
                    dispatchBinding(binding, { type: "request.finished", requestID })
                  }),
                ),
                // An operation this desktop cannot decode comes from a newer plugin; answer it so
                // the agent does not wait out the server's timeout.
                Effect.catchCause((cause) =>
                  Effect.sync(() => {
                    if (abort.signal.aborted) return
                    const error = Option.getOrUndefined(Cause.findErrorOption(cause))
                    reply(
                      requestID,
                      Schema.isSchemaError(error)
                        ? {
                            type: "failure",
                            code: "unsupported",
                            message:
                              "This desktop cannot decode the requested browser operation. Check the desktop and server versions.",
                          }
                        : invalidReply,
                    )
                  }),
                ),
                Effect.forkScoped,
              )

            const receive = client.event.subscribe().pipe(
              Stream.runForEach((event) =>
                Effect.gen(function* () {
                  if (event.type === "server.connected") {
                    yield* Deferred.succeed(connected, undefined)

                    return
                  }

                  if (event.type !== "rpc.experimental.browser.control") return

                  const frame = resolveControlFrame(
                    attachment.connectionID,
                    decodeControlHeader(event.data),
                    decodeControl(event.data),
                  )

                  if (frame.kind === "foreign") return

                  if (frame.kind === "attached") {
                    handle.network?.activate?.(frame.capabilities)

                    return dispatchBinding(binding, { type: "server.attached", fileRoots })
                  }

                  if (frame.kind === "incompatible") return dispatchBinding(binding, { type: "handshake.unsupported" })

                  // A newer server may add control events; this attachment keeps working without them.
                  if (frame.kind === "unrecognized")
                    return dispatchBinding(binding, { type: "control.unrecognized", controlType: frame.controlType })

                  if (frame.kind === "cancel")
                    return dispatchBinding(binding, { type: "request.cancelled", requestID: frame.requestID })
                  const abort = new AbortController()
                  handle.requests.set(frame.requestID, abort)
                  dispatchBinding(binding, { type: "request.started", requestID: frame.requestID })
                  yield* run(frame.requestID, abort)
                }),
              ),
            )

            const attach = rpc.attach({ ...attachment, version: 4 }, options)

            // A Location the server has only just started lists no plugin until its plugins have loaded, the browser's
            // among them. Ten seconds outlasts a server that starts every open project at once, as after an update.
            const loaded = client.plugin.list({ location: { directory: session.location.directory } }).pipe(
              Effect.repeat({
                until: (plugins) => plugins.data.length > 0,
                schedule: Schedule.spaced("100 millis").pipe(Schedule.upTo({ duration: "10 seconds" })),
              }),
              Effect.ignore,
            )

            const attachWithRetry = Deferred.await(connected).pipe(
              Effect.andThen(attach),
              // A Location still loading its plugins has no browser RPC to call yet, so only one that lists its
              // plugins and still refuses has no browser. An attachment the server accepted and then dropped stays
              // dropped: the server evicted its idle Location, which another call would start again.
              Effect.catchIf(
                (error) =>
                  attachmentFailure(error) === "unavailable" &&
                  selectBinding(machine.state, binding)?.status === "connecting",
                () => loaded.pipe(Effect.andThen(attach)),
              ),
              // Once a prewarmed binary WebSocket owns attachment liveness, a reverse-proxy idle timeout on the
              // silent attach HTTP request does not end the live attachment: the WebSocket's outcome governs it.
              Effect.catchCause((cause) =>
                handle.network?.streamActive?.() && handle.network.streamEnded
                  ? Effect.promise(() => handle.network!.streamEnded!)
                  : Effect.failCause(cause),
              ),
            )

            return yield* Effect.raceAllFirst([
              receive,
              Stream.fromQueue(outbound).pipe(Stream.runForEach((send) => send)),
              attachWithRetry,
              ...(handle.network?.streamEnded ? [Effect.promise(() => handle.network!.streamEnded!)] : []),
            ])
          }).pipe(
            Effect.matchCause({
              onSuccess: (result): AttachmentOutcome => (result === "replaced" ? "replaced" : "closed"),
              onFailure: (cause) =>
                Option.match(Cause.findErrorOption(cause), {
                  onNone: (): AttachmentOutcome => "closed",
                  onSome: attachmentFailure,
                }),
            }),
            // Inside the scope: closing the tunnels, the proxy and the partition's connections can take seconds, and
            // nothing that happens meanwhile changes why the attachment ended.
            Effect.tap((outcome) => Effect.sync(() => dispatchBinding(binding, { type: "attachment.ended", outcome }))),
            Effect.scoped,
          ),
          { signal: handle.abort.signal },
        )
        .catch(() => dispatchBinding(binding, { type: "attachment.ended", outcome: "closed" }))
      await handle.registered.promise

      if (!selectBinding(machine.state, binding)) throw new Error("browser.pane.registration.closed")
    },
    load(window: number, binding: string, tabID: Browser.TabID) {
      owned(window, binding)
      load(binding, tabID)
    },
    toolbarTab(window: number, binding: string, tabID: Browser.TabID) {
      owned(window, binding)
      const target = page(binding, tabID)

      // The visible toolbar's menu temporarily covers its native view. Resolve the clicked binding and
      // selection, not view visibility or the window's last activation (which can be in another session).
      if (!target || !handles.get(binding)?.shared || inventory(binding).focusedTabID !== tabID) return

      return { id: target.nativeID, pageTop: target.areaTop() }
    },
    notice(window: number, binding: string, tabID: Browser.TabID, token: string, dismiss: boolean, copy?: boolean) {
      owned(window, binding)

      return page(binding, tabID)?.answerNotice(token, dismiss, copy)
    },
    async reviewLink(window: number, binding: string, url: string) {
      owned(window, binding)
      const focused = selectBinding(machine.state, binding)?.focusedTabID
      const tab = (focused && page(binding, focused)) || create(binding)
      const id = tab.state().id
      await tab.ready

      if (page(binding, id) !== tab) throw new Error("browser.pane.unavailable")
      dispatchBinding(binding, { type: "tab.focused", tabID: id })
      tab.reviewLink(url)

      return id
    },
    find(window: number, binding: string, tabID: Browser.TabID, action: FindAction) {
      owned(window, binding)
      const target = page(binding, tabID)

      if (!target) throw new Error("browser.pane.unavailable")
      searches.get(target)?.run(action)
    },
    async answer(window: number, binding: string, tabID: Browser.TabID, id: number, answer: PromptAnswer) {
      owned(window, binding)
      await page(binding, tabID)?.answer(id, answer)
    },
    async inspect(window: number, binding: string, tabID: Browser.TabID, enabled: boolean) {
      owned(window, binding)
      await page(binding, tabID)?.inspect(enabled)
    },
    async highlight(window: number, binding: string, tabID: Browser.TabID, ref?: Browser.Ref) {
      owned(window, binding)
      await page(binding, tabID)?.highlight(ref)
    },
    zoom(window: number, binding: string, tabID: Browser.TabID, direction: "in" | "out" | "reset") {
      owned(window, binding)
      page(binding, tabID)?.zoom(direction)
    },
    async setViewport(window: number, binding: string, tabID: Browser.TabID, viewport: Viewport) {
      owned(window, binding)
      const target = load(binding, tabID)

      if (!target) throw new Error("browser.pane.unavailable")
      await target.setViewport(viewport)
    },
    async site(window: number, binding: string, tabID: Browser.TabID) {
      owned(window, binding)

      return (await page(binding, tabID)?.site()) ?? { cookies: 0 }
    },
    async clearCache(window: number, binding: string, tabID: Browser.TabID, address: string) {
      owned(window, binding)
      const handle = handles.get(binding)
      const origin = destinationOrigin(address)
      const current = () =>
        page(binding, tabID)?.contents.getURL() ?? selectTabSlot(machine.state, binding, tabID)?.tab.url

      if (!handle || !origin || destinationOrigin(current() ?? "") !== origin) throw new Error("browser.site.changed")
      page(binding, tabID)?.personCommand()
      const session = electron.session.fromPartition(handle.partition)
      await session.clearData({
        origins: [origin],
        originMatchingMode: "origin-in-all-contexts",
        dataTypes: ["cache", "serviceWorkers"],
      })

      if (handle.abort.signal.aborted || destinationOrigin(current() ?? "") !== origin) return
      await execute(
        binding,
        { action: { type: "reload", tabID, ignoreCache: true }, files: [] },
        handle.abort.signal,
        "user",
      )
    },
    async clearSite(window: number, binding: string, tabID: Browser.TabID) {
      owned(window, binding)
      await page(binding, tabID)?.clearSite()
    },
    async reveal(window: number, binding: string, tabID: Browser.TabID) {
      owned(window, binding)
      const tab = page(binding, tabID)
      const url = tab?.state().url
      const file = url && (await workspaceFile(input.verifier, url, selectFileRoots(machine.state, binding)))

      if (!file || !tab || page(binding, tabID) !== tab || tab.state().url !== url)
        throw new Error("browser.address.workspace")
      // Reveal a regular file in its folder; never hand even a validated file to its executable association.
      electron.shell.showItemInFolder(file.path)
    },
    async openPage(window: number, binding: string, tabID: Browser.TabID, expected: string) {
      owned(window, binding)
      const tab = page(binding, tabID)

      if (!tab) throw new Error("browser.pane.unavailable")
      await tab.openPage(expected)
    },
    async command(window: number, binding: string, command: Browser.Action) {
      owned(window, binding)
      const url = command.type === "navigate" || command.type === "tabs.open" ? command.url : undefined

      // The window explains a refused address by its code; the agent's commands get main's own message instead.
      const reason = url === undefined ? undefined : refusal(url, pagePolicy(binding))

      if (reason) throw new Error(reason)

      if (url !== undefined) {
        const remote = handles.get(binding)

        if (remote && !remote.shared) await remote.network?.grantPrivateTarget?.(normalizeURL(url, pagePolicy(binding)))
      }

      if (command.type === "navigate") dispatchBinding(binding, { type: "tab.addressed", tabID: command.tabID })

      if ("tabID" in command && command.type !== "tabs.focus") page(binding, command.tabID)?.personCommand()
      const closing = command.type === "tabs.close" ? page(binding, command.tabID) : undefined

      // A page that asks to confirm keeps its tab; its "Leave site?" closes it.
      if (closing && !(await closing.leave())) return
      // A navigation that the next one replaced, such as a second submit or a redirect, rejects with ERR_ABORTED while
      // the tab goes on loading; one the person stopped, or that became a download, commits no page; a slow one
      // outlives the command's deadline. None is a failed command, and a page that fails to load reports its own
      // error, which the window shows where the page would be.
      await execute(binding, { action: command, files: [] }, new AbortController().signal, "user", "present").catch(
        (error: Error) => {
          if (error instanceof FileVerificationError) throw new Error(error._tag)

          if (!pageReports(error)) throw error
        },
      )
    },
    async close(window: number, binding: string) {
      owned(window, binding)
      dispatchBinding(binding, { type: "owner.closed" })
    },
    async createTab(window: number, binding: string, owner: string, url: string) {
      owned(window, binding)
      const handle = handles.get(binding)

      if (!handle) throw new Error("browser.pane.unavailable")

      if (!handle.shared) await handle.network?.grantPrivateTarget?.(normalizeURL(url, pagePolicy(binding)))

      const grant = handle.pluginTabs.reserve(owner)

      // Never adopt an existing file tab, even when this plugin opens the same URL as the user.
      await execute(
        binding,
        { action: { type: "tabs.open", url }, files: [] },
        handle.abort.signal,
        "user",
        "new",
        undefined,
        grant.created,
      )
      grant.settled()

      return grant.id
    },
    async closeTab(window: number, binding: string, owner: string, id: string) {
      owned(window, binding)
      const tabID = handles.get(binding)?.pluginTabs.resolve(owner, id)

      if (!tabID || !selectTabSlot(machine.state, binding, tabID)) return false
      const closing = page(binding, tabID)

      if (closing && !(await closing.leave())) return false

      if (handles.get(binding)?.pluginTabs.resolve(owner, id) !== tabID) return false
      dispatchBinding(binding, { type: "tab.closed", tabID })

      return true
    },
    forget(server: string, session: string) {
      const storageKey = `${server}\n${session}`

      for (const binding of handles.keys()) {
        if (selectBinding(machine.state, binding)?.storageKey === storageKey)
          dispatchBinding(binding, { type: "client.closed" })
      }

      restore.remove(storageKey)
    },
    /**
     * The plugin is going away (reload, disable, or quit). Windows keep each pane's tabs as a
     * suspended attachment, like an idle server eviction, and register again once the pane is back.
     */
    async dispose() {
      clearInterval(sampling)
      electron.app.off("child-process-gone", childGone)
      dispatch({ type: "disposed" })
      await Promise.all(releasing)
      await runtime.dispose()
    },
  }
}
