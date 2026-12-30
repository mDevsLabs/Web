import { serverFileExists } from "../../component/media/file"
import { useMediaSources } from "../../component/media/source"
import { Prompt, type PromptRef } from "../../component/prompt"
import { appendToSessionPrompt } from "../../component/prompt/draft-stash"
import { useConfig, useNewDesigns } from "../../config"
import { useRichMedia } from "../../config/flag"
import { useArgs } from "../../context/args"
import { useClient } from "../../context/client"
import { useClipboard } from "../../context/clipboard"
import { useData } from "../../context/data"
import { useEditorContext } from "../../context/editor"
import { useEpilogue } from "../../context/epilogue"
import { Keymap, type KeymapCommand } from "../../context/keymap"
import { useLocal } from "../../context/local"
import { useLocation } from "../../context/location"
import { useMedia } from "../../context/media"
import { usePromptRef } from "../../context/prompt"
import { useRoute, useRouteData } from "../../context/route"
import { useTuiPaths } from "../../context/runtime"
import { useSessionTabs } from "../../context/session-tabs"
import { useStorage } from "../../context/storage"
import { useTheme } from "../../context/theme"
import { type ThinkingMode } from "../../context/thinking"
import parsers from "../../parsers-config"
import { Slot } from "../../plugin/render"
import { type ProjectedPrompt } from "../../prompt/codec"
import { usePromptRestore } from "../../prompt/restore"
import { SplitBorder } from "../../ui/border"
import { useDialog } from "../../ui/dialog"
import { DialogSelect } from "../../ui/dialog-select"
import { useToast } from "../../ui/toast"
import { errorMessage } from "../../util/error"
import { Locale } from "../../util/locale"
import { getScrollAcceleration } from "../../util/scroll"
import { createSingleFlight } from "../../util/single-flight"
import { createTimelineAnchors, groupID } from "./anchors"
import { Composer } from "./composer"
import { busyCounts, busyTab } from "./composer/tabs"
import { sameFindMatch } from "./find"
import { FindBar } from "./find-view"
import { FormPrompt } from "./form"
import { createSessionGallery, galleryMessages } from "./gallery"
import { defaultVerbosity, type GroupKind } from "./grouping/session"
import { SessionLocationMissing } from "./location-missing"
import { SessionRowView, BackgroundToolHint, RevertMessage } from "./messages"
import { QueuedPromptDock } from "./notices"
import { PermissionPrompt } from "./permission"
import { context, type PendingAction } from "./render-context"
import { createSessionRows, messageBoundaryIDs, sideThreadNoticeIndex, type SessionRow } from "./rows"
import { type PermissionRequest } from "@mdevs/mai-client"
import { SessionTurn } from "@mdevs/mai-util/session-turn"
import { ScrollBoxRenderable, TextAttributes, addDefaultParsers, type MouseEvent } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { useTerminalDimensions } from "../../util/terminal-dimensions"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, Show, Switch } from "solid-js"
import { createStore } from "solid-js/store"

import { NAVIGATION_SLACK_ID } from "./constants"

import { createSessionFind, registerSessionUpsell } from "./session-find"
import { createSessionCommands } from "./session-commands"
import { createSessionScroll } from "./session-scroll"

export { InlineToolRow, toolDisplay } from "./message-parts"
export { ExecuteCallSummaryRow } from "./execute"
export { executeCallSummary } from "../../util/tool-display"
export { genericToolSummary, subagentModelLabel } from "./tools"
export {
  changeCounts,
  parseApplyPatchFiles,
  parseDiagnostics,
  parseQuestionAnswers,
  parseQuestions,
  parseScriptChanges,
} from "./parse"

addDefaultParsers(parsers.parsers)

export function Session(props: {
  /** Rendu de la session intégrée dans un panneau latéral plutôt que comme page routée. */
  sessionID?: string
  presentation?: "panel" | "fullscreen"
  onClose?: () => void
  onToggleFullscreen?: () => void
  onOpenThreads?: () => void
  scrollRef?: (scroll: ScrollBoxRenderable | undefined) => void
  verticalTabsWidth: number
  promptMuted?: boolean
  sidebarVisible: boolean
  onToggleSidebar: () => void
  terminals?: boolean
  visibleTerminalID?: string
  onTerminalPicker?: (show: (() => void) | undefined) => void
  width?: number
}) {
  const epilogue = useEpilogue()
  const clipboard = useClipboard()
  const paths = useTuiPaths()
  const writeExport = async (file: string, content: string) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  const route = useRouteData("session")
  const embedded = () => props.sessionID !== undefined
  const docked = () => embedded() && props.presentation === "panel"
  const currentSessionID = () => props.sessionID ?? route.sessionID
  const sessionID = currentSessionID()
  const slackID = embedded() ? `${NAVIGATION_SLACK_ID}-${sessionID}` : NAVIGATION_SLACK_ID
  const jumpID = embedded() ? `session-jump-to-latest-${sessionID}` : "session-jump-to-latest"
  const newDesigns = useNewDesigns()
  const { navigate } = useRoute()
  const data = useData()
  const local = useLocal()
  const args = useArgs()
  const configState = useConfig()
  const config = configState.data
  const theme = useTheme()
  const promptRef = usePromptRef()
  const session = createMemo(() => data.session.get(currentSessionID()))
  const messages = () => data.session.message.list(currentSessionID())
  const messageIndexes = createMemo(() => new Map(messages().map((message, index) => [message.id, index])))
  const legacy = createMemo(() => SessionTurn.legacy(messages()))
  const messagesBeforeRevert = () => {
    const messageID = session()?.revert?.messageID
    if (!messageID) return messages()
    const index = messages().findIndex((message) => message.id === messageID)
    return index === -1 ? messages() : messages().slice(0, index)
  }
  const messagesFromRevert = () => {
    const messageID = session()?.revert?.messageID
    if (!messageID) return []
    const index = messages().findIndex((message) => message.id === messageID)
    return index === -1 ? [] : messages().slice(index)
  }
  const currentLocation = useLocation()
  const location = createMemo(() => session()?.location ?? currentLocation.ref)
  const richMedia = useRichMedia()
  const media = useMedia()

  createEffect(() => {
    if (!embedded()) currentLocation.set(location())
  })

  if (!embedded()) {
    createEffect(() => {
      const title = Locale.truncate(session()?.title ?? "", 50)
      epilogue.session({ title, sessionID: session()?.id })
    })
    onCleanup(() => epilogue.session())
  }
  // Session principale d’un fil parallèle /btw.
  const mainSessionID = createMemo(() => data.session.sideParent(currentSessionID()))
  const descendantSessionIDs = createMemo(() => {
    if (session()?.parentID) return []
    const own = data.session.family(currentSessionID()).filter((id) => id !== currentSessionID())
    const main = mainSessionID()
    if (!main || docked()) return own
    return [...own, ...data.session.family(main)]
  })
  const permissions = createMemo(() => {
    return [currentSessionID(), ...descendantSessionIDs()].flatMap(
      (sessionID) => data.session.permission.list(sessionID) ?? [],
    )
  })
  const promptedPermissions = createMemo(() =>
    local.permission.mode === "autoaccept"
      ? permissions().filter((request) => request.metadata?.required === true)
      : permissions(),
  )
  // The shown request stays until it is answered, so a newer one can't take its place under the cursor.
  const promptedPermission = createMemo((previous?: PermissionRequest) => {
    const requests = promptedPermissions()
    return requests.find((request) => request.id === previous?.id) ?? requests[0]
  })
  const forms = createMemo(() => {
    const global = data.session.form.list("global", location()) ?? []
    if (session()?.parentID) return global
    return [currentSessionID(), ...descendantSessionIDs()]
      .flatMap((sessionID) => data.session.form.list(sessionID) ?? [])
      .concat(global)
  })
  const pendingUsers = createMemo(() =>
    data.session.pending.list(currentSessionID()).flatMap((item) => (item.type === "user" ? [item] : [])),
  )
  const pendingDeliveries = createMemo(() => new Map(pendingUsers().map((item) => [item.id, item.delivery])))
  const queuedPrompts = createMemo(() =>
    pendingUsers().flatMap((item) =>
      item.delivery === "queue" ? [{ id: item.id, text: item.payload.text, payload: item.payload }] : [],
    ),
  )
  const openingTab = () => busyTab(busyCounts({ data, sessionID: currentSessionID(), location: location() }))
  const mediaSources = useMediaSources()
  const client = useClient()
  const visible = createMemo(() =>
    galleryMessages(messages(), richMedia(), session()?.revert?.messageID, queuedPrompts()),
  )
  const gallery = createSessionGallery(visible, () => session()?.location, {
    localServer: mediaSources.localServer,
    home: mediaSources.localServer ? paths.home : undefined,
    exists: (file, location) => serverFileExists(file, location, mediaSources),
    connected: () => client.connection.status() === "connected",
  })
  const [composer, setComposer] = createStore({
    open: false,
    tab: undefined as string | undefined,
  })
  const composerVisible = createMemo(
    () => promptedPermissions().length === 0 && (composer.open || (!!session()?.parentID && forms().length === 0)),
  )
  props.onTerminalPicker?.(() => setComposer({ open: true, tab: "terminals" }))
  onCleanup(() => props.onTerminalPicker?.(undefined))
  createEffect(() => {
    if (props.promptMuted && composer.open) setComposer("open", false)
  })
  const disabled = createMemo(() => promptedPermissions().length > 0 || forms().length > 0)

  const renderer = useRenderer()
  // Prepended so off-screen rows unmount before the shared terminal dimensions, and anything reading them, update.
  const onRendererResize = () => scrollCtrl?.windowTranscript()
  renderer.prependListener("resize", onRendererResize)
  onCleanup(() => renderer.off("resize", onRendererResize))
  const dimensions = useTerminalDimensions()
  const thinkingMode = createMemo<ThinkingMode>(() => config.session?.thinking ?? "hide")
  const showScrollbar = createMemo(() => config.session?.scrollbar ?? false)
  const markdownMode = createMemo(() => config.session?.markdown ?? "rendered")
  const diffWrapMode = createMemo(() => config.diffs?.wrap ?? "word")
  const groupExploration = createMemo(() => config.session?.grouping !== "none")
  const verbosity = createMemo(() => config.session?.verbosity ?? defaultVerbosity)
  // High opens exploration and instruction summaries by default; everything else starts collapsed.
  const groupExpanded = (groupID: string, kind: GroupKind | "compaction") =>
    sessionTabs.groupExpanded(sessionID, groupID) ??
    (verbosity() === "high" && (kind === "exploration" || kind === "instructions"))
  const groupedKind = (kind: GroupKind) =>
    kind === "reasoning" ? thinkingMode() === "hide" : kind === "exploration" ? groupExploration() : true

  Keymap.createLayer(() => ({
    priority: 10,
    enabled: () => props.sidebarVisible && dimensions().width - props.verticalTabsWidth <= 120 && !disabled(),
    commands: [
      { bind: "escape,ctrl+c", title: "Fermer la barre latérale", group: "Session", run: props.onToggleSidebar },
    ],
  }))
  const backShortcut = Keymap.useShortcut("session.side.back")
  const focusLeftShortcut = Keymap.useShortcut("pane.focus.left")
  const sideRunning = createMemo(() => !!mainSessionID() && data.session.status(currentSessionID()) === "running")
  const sideColor = createMemo(() => (theme.categorical[2] ?? theme.categorical[0])[newDesigns() ? 400 : 200])
  const sideNotice = createMemo(() => (mainSessionID() ? sideThreadNoticeIndex(messages()) : -1))
  const copiedCount = createMemo(() => {
    const index = sideNotice()
    if (index <= 0) return 0
    return messages()
      .slice(0, index)
      .filter((message) => message.type === "user" || message.type === "assistant").length
  })
  const hasMoreHistory = (id: string) => sideNotice() === -1 && data.session.message.more(id)
  const backToMain = () => {
    if (props.onClose) {
      props.onClose()
      return
    }
    const main = mainSessionID()
    if (main) navigate({ type: "session", sessionID: main })
  }
  const leaveMissing = (id: string) => {
    if (embedded()) {
      props.onClose?.()
      return
    }
    if (sessionTabs.enabled()) {
      sessionTabs.close(id)
      return
    }
    navigate({ type: "home" })
  }
  const paneWidth = createMemo(() => props.width ?? dimensions().width - props.verticalTabsWidth)
  const paddingX = createMemo(() => (paneWidth() < 44 ? 1 : 2))
  const contentWidth = createMemo(() => paneWidth() - paddingX() * 2)
  const models = createMemo(() => data.location.model.list(location()) ?? [])

  const scrollAcceleration = createMemo(() => getScrollAcceleration(config))
  const toast = useToast()
  const restorePrompt = usePromptRestore()
  const autoApproved = new Set<string>()
  createEffect(() => {
    if (local.permission.mode !== "autoaccept") return
    permissions().forEach((request) => {
      if (request.metadata?.required === true || autoApproved.has(request.id)) return
      autoApproved.add(request.id)
      void data.session.permission
        .reply({
          sessionID: request.sessionID,
          decision: "once",
          requestID: request.id,
        })
        .catch((error) => {
          autoApproved.delete(request.id)
          toast.error(error)
        })
    })
  })
  const editor = useEditorContext()
  const [rowsSynced, setRowsSynced] = createSignal(false)
  let pendingWindow: { oldest?: string; first?: SessionRow; start: number; end?: number } | undefined
  let scrollCtrl: ReturnType<typeof createSessionScroll> | undefined
  const rows = createSessionRows(
    () => currentSessionID(),
    (id) => {
      if (id === sessionID) setRowsSynced(true)
    },
    // A scroll-triggered history load joins this boundary load instead of publishing its own page.
    () => scrollCtrl?.pinAbove(),
    (delta) => {
      const window = pendingWindow
      if (!window || messages()[0]?.id === window.oldest) return
      pendingWindow = undefined
      const index = window.first ? rows.indexOf(window.first) : -1
      const shift = index >= 0 ? index - window.start : delta
      if (shift <= 0) return
      scrollCtrl?.setHiddenRows(window.start + shift)
      if (window.end !== undefined) scrollCtrl?.setVisibleRowsEnd(window.end + shift)
    },
  )
  const boundaries = createMemo(() => messageBoundaryIDs(rows, messages()))
  const anchors = createTimelineAnchors()
  const [synced, setSynced] = createSignal(false)
  const sessionTabs = useSessionTabs()
  if (embedded()) onCleanup(sessionTabs.retain(sessionID))
  const dialog = useDialog()
  let seeded = false
  let sent = false
  let restored = false
  let scroll: ScrollBoxRenderable
  let findState: ReturnType<typeof createSessionFind> | undefined
  const scrollState = createSessionScroll({
    sessionID,
    routeSessionID: () => route.sessionID,
    data,
    rows,
    anchors,
    sessionTabs,
    renderer,
    getScroll: () => scroll,
    isRestored: () => restored,
    getFindActivePattern: () => findState?.findActivePattern(),
    groupExpanded,
    groupedKind,
    dialog,
    hasMoreHistory,
  })
  scrollCtrl = scrollState
  const {
    hiddenRows,
    setHiddenRows,
    visibleRowsEnd,
    setVisibleRowsEnd,
    hidden,
    visibleEnd,
    visibleRows,
    navigationMessage,
    navigationSlack,
    firstJump,
    setFirstJump,
    awayFromBottom,
    afterLayout,
    prependHistory,
    revealOlderRows,
    revealNewerRows,
    ensureAllRows,
    contentResized,
    updateAwayFromBottom,
    saveScrollAnchor,
    restoreScrollPosition,
    clearMessageNavigation,
    alignMessage,
    scrollToMessage,
    jumpToMessage,
    toBottom,
    moveTranscript,
    isWindowPending,
  } = scrollState
  const [latestHovered, setLatestHovered] = createSignal(false)
  createEffect(() => {
    if (!awayFromBottom()) setLatestHovered(false)
  })

  createEffect(
    on(
      () =>
        [
          dimensions().width,
          dimensions().height,
          props.verticalTabsWidth,
          embedded() ? props.width : undefined,
        ] as const,
      (_, previous) => {
        if (!previous) return
        clearMessageNavigation()
        if (scroll && !scroll.isDestroyed) updateAwayFromBottom()
      },
    ),
  )

  createEffect(
    on([descendantSessionIDs, () => client.connection.status()], ([sessionIDs, status]) => {
      if (status !== "connected") return
      void Promise.allSettled(
        sessionIDs.flatMap((sessionID) => [data.session.permission.sync(sessionID), data.session.form.sync(sessionID)]),
      )
    }),
  )

  createEffect(
    on([mainSessionID, () => client.connection.status()], ([main, status]) => {
      if (status !== "connected" || !main || data.session.get(main)) return
      void data.session.sync(main).catch(() => undefined)
    }),
  )

  createEffect(() => {
    if (client.connection.status() !== "connected") return
    setSynced(false)
    const sessionID = currentSessionID()
    void (async () => {
      await Promise.all([
        data.session.sync(sessionID, { children: true }),
        data.session.permission.sync(sessionID).catch(() => undefined),
        data.session.form.sync(sessionID).catch(() => undefined),
      ])
      const info = data.session.get(sessionID)
      if (!info) {
        toast.show({
          message: `Session introuvable : ${sessionID}`,
          variant: "error",
          duration: 5000,
        })
        leaveMissing(sessionID)
        return
      }
      if (!embedded()) editor.reconnect(info.location.directory)
      void data.job.sync(data.session.root(sessionID)).catch(() => undefined)
      setSynced(true)
    })().catch((error) => {
      if (currentSessionID() !== sessionID) return
      toast.show({
        message: errorMessage(error),
        variant: "error",
        duration: 5000,
      })
      leaveMissing(sessionID)
    })
  })

  createEffect(() => {
    if (restored || !synced() || !rowsSynced() || !scroll || scroll.isDestroyed) return
    restored = true
    // Initial synchronization can finish after the reader has already navigated.
    if (!scrollState.isAwayFromBottom()) restoreScrollPosition()
  })
  onCleanup(() => {
    props.scrollRef?.(undefined)
    scrollState.cleanup()
    if (!scroll || scroll.isDestroyed) return
    scroll.verticalScrollBar.off("change", updateAwayFromBottom)
    scroll.content.off("resize", contentResized)
    saveScrollAnchor(true)
  })
  const [prompt, setPrompt] = createSignal<PromptRef>()
  const bind = (r: PromptRef | undefined) => {
    setPrompt(r)
    promptRef.set(r)
    if (seeded || !route.prompt || !r) return
    seeded = true
    r.set(route.prompt)
  }

  createEffect(() => {
    const current = prompt()
    if (embedded() || sent || !current || !synced() || !local.model.ready || !local.model.catalogReady) return
    if (!local.agent.current() || !local.model.current()) return
    if (!args.prompt || route.prompt?.text !== args.prompt || current.current.text !== args.prompt) return
    sent = true
    current.submit()
  })

  const storage = useStorage()
  let sessionDisposed = false
  onCleanup(() => {
    sessionDisposed = true
  })
  registerSessionUpsell({
    dialog,
    storage,
    data,
    route,
    messages,
    prompt,
    restorePrompt,
    toast,
    isDisposed: () => sessionDisposed,
  })

  const runPendingAction = createSingleFlight<string>()
  // Uses the captured sessionID: after an await, route.sessionID may already name another tab, or none.
  const requestPending = async (action: PendingAction, inboxID: string, failureLabel?: string) => {
    const request =
      action === "steer"
        ? client.api.session.inbox.update({ sessionID, inboxID, delivery: "steer" })
        : action === "queue"
          ? client.api.session.inbox.update({ sessionID, inboxID, delivery: "queue" })
          : client.api.session.inbox.cancel({ sessionID, inboxID })
    const error = await request.then(
      () => undefined,
      (error) => error,
    )
    if (!error) return true
    const label = failureLabel ?? (action === "cancel" ? "delete" : action)
    toast.show({
      title: `Échec de l’action (${label}) sur l’invite en attente`,
      message: errorMessage(error),
      variant: "error",
    })
    return false
  }
  const mutatePending = async (action: PendingAction, inboxID: string) =>
    (await runPendingAction(inboxID, () => requestPending(action, inboxID))) ?? false
  // The cancel releases blobs nothing else references, so media refs load into the draft first. Resolves with the
  // composer it wrote to, if any, once the prompt is back; undefined if the cancel failed or was already running.
  const undoPending = (inboxID: string, message: ProjectedPrompt, failureLabel?: string) =>
    runPendingAction(inboxID, async () => {
      const restored = await restorePrompt(message)
      if (!(await requestPending("cancel", inboxID, failureLabel))) return
      return { composer: appendToSessionPrompt(sessionID, restored, renderer.widthMethod, { redoable: false }) }
    })
  const openQueuedPrompts = () =>
    dialog.replace(() => (
      <DialogSelect
        title="Invites en file d’attente"
        searchInTitle
        titlePlaceholder="Rechercher dans les invites en file d’attente"
        options={queuedPrompts().map((prompt, index) => ({
          title: prompt.text,
          value: prompt.id,
          footer: `${index + 1} sur ${queuedPrompts().length}`,
        }))}
        onSelect={(option) => {
          void mutatePending("steer", option.value).then((steered) => {
            if (steered) dialog.clear()
          })
        }}
        actions={[
          {
            command: "queued_prompt.delete",
            title: "supprimer",
            onTrigger: (option) => {
              const last = queuedPrompts().length === 1
              void mutatePending("cancel", option.value).then((cancelled) => {
                if (cancelled && last) dialog.clear()
              })
            },
          },
          {
            command: "queued_prompt.undo",
            title: "annuler",
            onTrigger: (option) => {
              const target = prompt()
              const queued = queuedPrompts().find((item) => item.id === option.value)
              if (!target || !queued) return
              if (target.mode === "shell" && target.current.text) {
                toast.show({ message: "Quittez le mode shell avant d’annuler une invite en file", variant: "error" })
                return
              }
              void undoPending(queued.id, queued.payload, "annulation")
                .then((undone) => {
                  if (!undone || sessionDisposed) return
                  dialog.clear()
                  undone.composer?.focus()
                })
                .catch((error) =>
                  toast.show({
                    title: "Impossible d’annuler l’invite en attente",
                    message: errorMessage(error),
                    variant: "error",
                  }),
                )
            },
          },
        ]}
        footerHints={[{ title: "orienter", label: "entrée", group: "primary" }]}
      />
    ))
  const resolvedFindState = createSessionFind({
    rows,
    data,
    route,
    anchors,
    getScroll: () => scroll,
    ensureAllRows,
    alignMessage,
    prompt,
  })
  findState = resolvedFindState
  const {
    findEnabled,
    findOpen,
    setFindOpen,
    findFocus,
    setFindFocus,
    findQuery,
    findActivePattern,
    findShown,
    setFindShown,
    findList,
    findIndex,
    findCurrent,
    locateFind,
    searchFind,
    moveFind,
    closeFind,
  } = resolvedFindState

  const { globalCommands, baseAndUnfocusedCommands, baseCommands } = createSessionCommands({
    renderer,
    dialog,
    data,
    route,
    sessionID,
    client,
    navigate,
    location,
    currentLocation,
    sessionTabs,
    local,
    media,
    clipboard,
    paths,
    toast,
    config,
    configState,
    setComposer,
    composer,
    getScroll: () => scroll,
    moveTranscript,
    toBottom,
    clearMessageNavigation,
    afterLayout,
    isWindowPending,
    firstJump,
    setFirstJump,
    hiddenRows,
    visibleRowsEnd,
    setHiddenRows,
    setVisibleRowsEnd,
    hidden,
    visibleEnd,
    prependHistory,
    rows,
    updateAwayFromBottom,
    messages,
    messagesBeforeRevert,
    pendingDeliveries,
    queuedPrompts,
    undoPending,
    restorePrompt,
    openQueuedPrompts,
    jumpToMessage,
    prompt,
    findEnabled,
    setFindOpen,
    setFindFocus,
    gallery,
    session,
    navigationMessage,
    scrollToMessage,
    openingTab,
    verbosity,
    groupExploration,
    thinkingMode,
    showScrollbar,
    writeExport,
  })

  const commands = createMemo(() =>
    [...globalCommands, ...baseAndUnfocusedCommands, ...baseCommands()].map(
      (command) =>
        ({
          bind: false,
          palette: true as const,
          ...command,
        }) satisfies KeymapCommand,
    ),
  )

  Keymap.createLayer(() => ({
    mode: "global",
    commands: commands(),
  }))

  // Scrolling stays off while the media viewer covers the transcript.
  Keymap.createLayer(() => ({
    mode: "global",
    enabled: () => !media.viewer(),
    bindings: globalCommands.map((command) => command.id),
  }))

  Keymap.createLayer(() => ({
    mode: "composer",
    enabled: () => renderer.currentFocusedEditor === null,
    bindings: baseAndUnfocusedCommands.map((command) => command.id),
  }))

  // Esc interrompt un fil actif, donc il ne revient en arrière qu’au repos et Find fermé.
  Keymap.createLayer(() => ({
    enabled: () => !!mainSessionID() && !sideRunning() && !disabled() && !findOpen(),
    commands: [
      { id: "session.side.back", title: "Revenir à la session principale", group: "Session", run: backToMain },
    ],
  }))

  Keymap.createLayer(() => ({
    bindings: [...baseAndUnfocusedCommands, ...baseCommands()].map((command) => command.id),
  }))

  createEffect(
    on(
      () => currentSessionID(),
      () => {
        setComposer("open", false)
        clearMessageNavigation()
      },
    ),
  )

  // Memoized per axis so width readers do not re-run on height-only resizes
  // (dimensions() is one object signal with identity equality) and vice versa.
  const terminalWidth = createMemo(() => dimensions().width)
  const terminalHeight = createMemo(() => dimensions().height)

  return (
    <context.Provider
      value={{
        anchors,
        groupExpanded,
        setGroupExpanded: (id, expanded, anchor) => {
          // A group that ends the transcript would open off screen while the reader follows the bottom.
          const last = rows.findLast((row) => row.type !== "assistant-footer" && row.type !== "turn-usage")
          const ending = last?.type === "group" && groupID(last, 0) === id
          // Keeps the toggled disclosure's header on its viewport row through the next layout.
          if (anchor && !(ending && !scrollState.isAwayFromBottom())) afterLayout(scroll.anchor(anchor))
          sessionTabs.setGroupExpanded(sessionID, id, expanded)
          afterLayout(saveScrollAnchor)
        },
        get width() {
          return contentWidth()
        },
        terminal: {
          get width() {
            return terminalWidth()
          },
          get height() {
            return terminalHeight()
          },
        },
        sessionID: currentSessionID(),
        raised: docked,
        thinkingMode,
        markdownMode,
        groupExploration,
        diffWrapMode,
        models,
        messageIndex: (messageID) => messageIndexes().get(messageID),
        legacyTurns: legacy,
        config,
        mutatePending,
        pendingDelivery: (inboxID) => pendingDeliveries().get(inboxID),
        find: {
          pattern: findActivePattern,
          current: findCurrent,
          counted: (part, pattern, count) => {
            const key = `${part.messageID}:${part.partID}`
            const shown = findShown[key]
            if (shown?.source === pattern.source && shown.text === part.text && shown.count === count) return
            setFindShown(key, { source: pattern.source, text: part.text, count })
          },
          located: (match, row) => {
            const pattern = findActivePattern()
            if (!pattern) return
            resolvedFindState.findSpot = { match, pattern, row }
            const seek = resolvedFindState.findSeek
            if (seek && sameFindMatch(seek, match)) afterLayout(() => locateFind(seek))
          },
        },
        media: gallery,
      }}
    >
      <box flexDirection="row" flexGrow={1} minHeight={0}>
        <box
          flexGrow={1}
          minWidth={0}
          minHeight={0}
          paddingBottom={1}
          paddingLeft={paddingX()}
          paddingRight={paddingX()}
        >
          <Show when={session()}>
            <Show when={mainSessionID()}>
              {(main) => {
                const hintColor = () => (props.promptMuted ? theme.text.action.primary.disabled : theme.text.muted)
                const hintAttrs = () => (props.promptMuted ? TextAttributes.DIM : 0)
                const mainTitle = () => data.session.get(main())?.title ?? "session principale"
                const subtitle = () =>
                  docked() ? ` · ${session()?.title ?? "Fil parallèle"}` : ` depuis ${mainTitle()}`
                const onCloseClick = (event: MouseEvent) => {
                  if (event.button !== 0) return
                  event.stopPropagation()
                  backToMain()
                }
                return (
                  <box flexShrink={0} flexDirection="column" paddingTop={docked() ? 1 : 0} paddingBottom={1}>
                    <box
                      id={embedded() ? "btw-panel-header" : "btw-header"}
                      flexShrink={0}
                      flexDirection="row"
                      gap={1}
                      backgroundColor={docked() ? undefined : theme.background.raised.base}
                      border={docked() ? undefined : ["left"]}
                      borderColor={docked() ? undefined : sideColor()}
                      customBorderChars={docked() ? undefined : SplitBorder.customBorderChars}
                      paddingLeft={docked() ? 0 : 1}
                      paddingRight={docked() ? 0 : 1}
                    >
                      <box
                        flexDirection="row"
                        flexGrow={1}
                        minWidth={0}
                        onMouseUp={(event) => {
                          if (event.button !== 0 || !props.onOpenThreads) return
                          event.stopPropagation()
                          props.onOpenThreads()
                        }}
                      >
                        <text
                          fg={props.promptMuted ? theme.text.muted : sideColor()}
                          attributes={TextAttributes.BOLD}
                          flexShrink={0}
                          wrapMode="none"
                          selectable={false}
                        >
                          /btw
                        </text>
                        <text
                          fg={theme.text.muted}
                          wrapMode="none"
                          flexGrow={1}
                          minWidth={0}
                          truncate
                          selectable={false}
                        >
                          {subtitle()}
                        </text>
                      </box>
                      <Show when={props.onToggleFullscreen}>
                        {(toggle) => (
                          <text
                            fg={hintColor()}
                            attributes={hintAttrs()}
                            flexShrink={0}
                            wrapMode="none"
                            selectable={false}
                            onMouseUp={(event) => {
                              if (event.button !== 0) return
                              event.stopPropagation()
                              toggle()()
                            }}
                          >
                            {docked() ? "⤢" : "⤡"}
                          </text>
                        )}
                      </Show>
                      <Show
                        when={sideRunning()}
                        fallback={
                          <text
                            fg={props.promptMuted ? theme.text.action.primary.disabled : theme.text.base}
                            attributes={hintAttrs()}
                            flexShrink={0}
                            wrapMode="none"
                            selectable={false}
                            onMouseUp={onCloseClick}
                          >
                            <Show when={backShortcut()} fallback="×">
                              {(shortcut) => (
                                <>
                                  {shortcut() === "escape" ? "esc" : shortcut()}
                                  <span style={props.promptMuted ? {} : { fg: theme.text.muted }}>
                                    {` ${embedded() ? "fermer" : "retour"}`}
                                  </span>
                                </>
                              )}
                            </Show>
                          </text>
                        }
                      >
                        <Show when={embedded() && focusLeftShortcut()}>
                          {(shortcut) => (
                            <text
                              fg={props.promptMuted ? theme.text.action.primary.disabled : theme.text.base}
                              attributes={hintAttrs()}
                              flexShrink={0}
                              wrapMode="none"
                              selectable={false}
                              onMouseUp={docked() ? undefined : onCloseClick}
                            >
                              {shortcut()}
                              <span style={props.promptMuted ? {} : { fg: theme.text.muted }}> principale</span>
                            </text>
                          )}
                        </Show>
                        <text
                          fg={hintColor()}
                          attributes={hintAttrs()}
                          flexShrink={0}
                          wrapMode="none"
                          selectable={false}
                          onMouseUp={onCloseClick}
                        >
                          {embedded() ? "×" : "× retour"}
                        </text>
                      </Show>
                    </box>
                  </box>
                )
              }}
            </Show>
            {/* Hors du <scrollbox> : scroll.getChildren() est indexé 1:1 avec visibleRows(). */}
            <Show when={sideNotice() !== -1 && (copiedCount() > 0 || data.session.message.more(currentSessionID()))}>
              {(() => {
                const divider = createMemo(() => {
                  const raw = "contexte de la session principale"
                  const width = Math.max(8, contentWidth())
                  const label = ` ${Locale.truncate(raw, Math.max(4, width - 6))} `
                  const rule = Math.max(1, Math.floor((width - label.length) / 2))
                  const right = Math.max(1, width - label.length - rule)
                  return `${"─".repeat(rule)}${label}${"─".repeat(right)}`
                })
                return (
                  <box flexShrink={0}>
                    <text fg={theme.text.muted} wrapMode="none" truncate>
                      {divider()}
                    </text>
                  </box>
                )
              })()}
            </Show>
            <box flexGrow={1} minHeight={0} position="relative">
              <scrollbox
                ref={(r) => {
                  scroll = r
                  props.scrollRef?.(r)
                  scroll.verticalScrollBar.on("change", updateAwayFromBottom)
                  scroll.content.on("resize", contentResized)
                }}
                viewportOptions={{
                  paddingRight: showScrollbar() ? 1 : 0,
                }}
                verticalScrollbarOptions={{
                  paddingLeft: 1,
                  visible: showScrollbar(),
                  trackOptions: {
                    backgroundColor: theme.decrease(theme.background.raised.base),
                    foregroundColor: theme.border.base,
                  },
                }}
                stickyScroll={!navigationMessage() && !navigationSlack()}
                stickyStart="bottom"
                // Rows never grow or shrink, so a change to one row lays out only that row.
                contentOptions={{ layoutMode: "list" }}
                flexGrow={1}
                scrollAcceleration={scrollAcceleration()}
                onMouseScroll={(event) => {
                  if (firstJump()) clearMessageNavigation()
                  if (event.scroll?.direction === "up" && revealOlderRows()) return
                  if (event.scroll?.direction === "down" && revealNewerRows()) return
                  updateAwayFromBottom()
                }}
              >
                <For each={visibleRows()}>
                  {(row, index) => (
                    <SessionRowView
                      row={row}
                      message={(messageID) => data.session.message.get(currentSessionID(), messageID)}
                      boundaryID={boundaries()[index() + hidden()]}
                    />
                  )}
                </For>
                <BackgroundToolHint messages={messages()} />
                <Show when={session()?.revert?.messageID}>
                  <RevertMessage
                    count={messagesFromRevert().filter((message) => message.type === "user").length}
                    files={session()!.revert!.files ?? []}
                  />
                </Show>
                <Show when={navigationSlack()}>
                  {(height) => <box id={slackID} height={height()} flexShrink={0} />}
                </Show>
              </scrollbox>
            </box>
            <box height={1} flexShrink={0} flexDirection="row" justifyContent="flex-end">
              <Show when={firstJump()}>
                <text fg={theme.text.feedback.info.base}>Chargement de l’historique de session…</text>
              </Show>
              <Show when={!firstJump() && awayFromBottom()}>
                <box
                  id={jumpID}
                  paddingLeft={1}
                  onMouseOver={() => setLatestHovered(true)}
                  onMouseOut={() => setLatestHovered(false)}
                  onMouseUp={toBottom}
                >
                  <text fg={latestHovered() ? theme.text.action.secondary.hovered : theme.text.action.secondary.base}>
                    Aller au dernier ↓
                  </text>
                </box>
              </Show>
            </box>
            <box flexShrink={0}>
              <Show when={!composer.open && !disabled() && queuedPrompts().length > 0}>
                <QueuedPromptDock prompts={queuedPrompts()} onOpen={openQueuedPrompts} />
              </Show>
              <Slot path="session.composer.top" input={{ sessionID: currentSessionID() }} />
              <Composer
                sessionID={currentSessionID()}
                open={composerVisible()}
                defaultTab={composer.tab ?? (session()?.parentID ? "subagents" : undefined)}
                onClose={() => {
                  const parent = session()?.parentID
                  if (parent) {
                    navigate({ type: "session", sessionID: parent })
                    return
                  }
                  setComposer("open", false)
                }}
                terminals={props.terminals}
                visibleTerminalID={props.visibleTerminalID}
              />
              <Switch>
                <Match when={composerVisible()}>{null}</Match>
                <Match when={promptedPermissions().length > 0}>
                  <Show when={promptedPermission()?.id} keyed>
                    {(_) => {
                      const request = promptedPermission()
                      return request ? (
                        <PermissionPrompt
                          request={request}
                          directory={session()?.location.directory}
                          width={paneWidth()}
                          origin={
                            mainSessionID() && request.sessionID !== currentSessionID()
                              ? (data.session.get(request.sessionID)?.title ?? "session principale")
                              : undefined
                          }
                        />
                      ) : null
                    }}
                  </Show>
                </Match>
                <Match when={forms().length > 0}>
                  <Show when={forms()[0]?.id} keyed>
                    {(_) => {
                      const form = forms()[0]
                      return form ? <FormPrompt form={form} /> : null
                    }}
                  </Show>
                </Match>
                <Match when={session() && currentLocation.error?.location.directory === session()!.location.directory}>
                  <SessionLocationMissing
                    directory={session()!.location.directory}
                    projectID={session()!.projectID}
                    sessionID={currentSessionID()}
                  />
                </Match>
                <Match when={!disabled()}>
                  <Show when={findOpen()}>
                    <FindBar
                      query={findQuery()}
                      index={findIndex()}
                      count={findList().length}
                      focus={findFocus()}
                      onInput={searchFind}
                      onMove={moveFind}
                      onClose={closeFind}
                    />
                  </Show>
                  {/* Hidden rather than unmounted, so the draft, cursor and undo history survive Find. */}
                  <Prompt
                    visible={!findOpen()}
                    ref={bind}
                    muted={props.promptMuted}
                    onSubmit={() => {
                      if (config.session?.submit_scroll !== "keep") toBottom()
                    }}
                    onEmptySubmit={async () => {
                      const next = queuedPrompts()[0]
                      if (!next) return false
                      return mutatePending("steer", next.id)
                    }}
                    sessionID={currentSessionID()}
                    width={paneWidth()}
                    compact={docked()}
                    accent={mainSessionID() ? sideColor() : undefined}
                    agentLabel={mainSessionID() ? "/btw" : undefined}
                    placeholder={
                      mainSessionID()
                        ? paneWidth() >= 54
                          ? "Poser une question de suivi… « Dis à l’agent principal de… »"
                          : "Poser une question de suivi…"
                        : undefined
                    }
                  />
                </Match>
              </Switch>
            </box>
          </Show>
        </box>
      </box>
    </context.Provider>
  )
}
