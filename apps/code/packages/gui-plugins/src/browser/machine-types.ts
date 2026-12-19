import type { Browser } from "@mdevs/mai-plugin-browser/rpc"

/** How long a registration waits for main's answer, above main's own 15 s attach timeout. */

export const REGISTER_TIMEOUT_MS = 20_000

export const RETRY_BASE_MS = 1_000

export const RETRY_MAX_MS = 30_000

/**
 * How many registrations may fail in a row while a pane with nothing to show yet still counts as on its way. Past
 * that the retries go on, and the pane says the browser could not open.
 */
export const PENDING_RETRIES = 4

/** The pane's main-process Ipc: running in a generation, starting or restarting, or gone. */
export type Ipc =
  | { readonly status: "active"; readonly generation: number }
  | { readonly status: "pending" }
  | { readonly status: "inactive" }

/**
 * One session's native binding. `attempt` names the current binding (`registering`, `ready`) or retry timer
 * (`backoff`), so results of a superseded one are ignored. `attempts` counts registrations that failed in a row, which
 * sets the backoff.
 * - `idle`: nothing asked for the pane yet, e.g. the server is still creating the session.
 * - `registering`: a binding waits for main to take it.
 * - `ready`: main took the binding.
 * - `backoff`: main closed or refused the binding; a timer registers again.
 * - `suspended`: the tabs stay without a binding. `idle`: the server evicted it, and a user or agent wakes it. `ipc`:
 *   the pane's Ipc is gone, and it registers again once the Ipc is back.
 * - `blocked`: another window took the session (`replaced`), until the person comes to it here again or no desktop
 *   holds it, or the server lacks it (`missing`).
 */
export type Phase =
  | { readonly status: "idle" }
  | { readonly status: "registering"; readonly attempt: number; readonly attempts: number }
  | { readonly status: "ready"; readonly attempt: number }
  | { readonly status: "backoff"; readonly attempt: number; readonly attempts: number }
  | { readonly status: "suspended"; readonly reason: "idle" | "ipc" | "unlisted" }
  | { readonly status: "blocked"; readonly reason: "replaced" | "missing" | "unsupported" }

/** A tab a page or link opened, and the tab it stands after in the strip, as the desktop reports it once. */
export type Placed = { readonly tabID: Browser.TabID; readonly after: Browser.TabID }

/** How the session's side-panel strip follows the desktop's tab inventory. */
export type Strip = {
  /** The session's location is known, so the strip can be written. */
  readonly located: boolean
  /** Tab IDs of the last inventory the strip received, to tell new tabs from ones the user just closed. */
  readonly mirrored: readonly Browser.TabID[]
  /** A native inventory arrived while the strip could not be written; the next sync prunes with it. */
  readonly prune: boolean
  /** A tab main asked to select while the strip could not be written. */
  readonly focus: Browser.TabID | undefined
  /**
   * Saved tabs the person closed in the strip before an inventory named them. The first native inventory that has one
   * closes it on the desktop, and the strip does not take it back.
   */
  readonly dismissed: readonly string[]
  /**
   * Tabs whose close the person asked the desktop for, each by its command's request, until the desktop answers or
   * an inventory leaves the tab out. The strip dropped each at once, and does not take it back meanwhile.
   */
  readonly closing: readonly { readonly tabID: Browser.TabID; readonly request: number }[]
  /**
   * The saved tab the person selected in the strip before an inventory named it, not the one the strip mounted with.
   * The first native inventory that has it, with another tab in front, brings it to the front on the desktop too.
   */
  readonly selected: string | undefined
}

/**
 * The address field focus a user's new blank tab asks for.
 * - `opening`: the tab is requested; `known` are the tabs before it, and `settled` is true once the command answered.
 * - `ready`: the new blank tab; its pane focuses the address field once it shows it.
 */
export type AddressFocus =
  | { readonly status: "none" }
  | {
      readonly status: "opening"
      readonly request: number
      readonly known: readonly Browser.TabID[]
      readonly settled: boolean
    }
  | { readonly status: "ready"; readonly tabID: Browser.TabID }

/**
 * Something that did not work: the raw `code`, such as `browser.address.web`, and the command the person attempted,
 * which is undefined when main reported the error by itself. `id` tells one failure from the next with the same code.
 */
export type Failure = {
  readonly id: number
  readonly code: string
  readonly action: Browser.Action | undefined
}

export type Attachment = {
  readonly serverID: string
  readonly phase: Phase
  /** The desktop's tab inventory, kept while suspended or retrying so a new binding restores it. */
  readonly browser: Browser.State | null
  /** Host embed per tab page of the current binding. */
  readonly embeds: Readonly<Record<string, string | undefined>>
  /**
   * The last failed command or the last error main reported, until the person's next command, their dismissal or a
   * newer one. A healthy inventory keeps it: the person may not have read it yet.
   */
  readonly failure: Failure | undefined
  readonly strip: Strip
  readonly addressFocus: AddressFocus
  /**
   * `dismissed`: the person closed the pane during a run in which it had shown the agent's page (`shown`), so nothing
   * opens it again until the run ends, their next queued prompt starts, or they open it themselves.
   */
  readonly side: "unobserved" | "open" | "closed" | "dismissed"
  /**
   * The pane has shown the agent's page in this run: a show request opened or took the pane, or the agent worked in
   * the tab the open pane showed. Closing a pane that showed none of that says nothing about the agent's pages.
   */
  readonly shown: boolean
  /**
   * What an agent's activity asked of the pane, kept while it cannot be decided: the strip cannot be written yet, or
   * the inventory that carries the tab has not arrived. It holds only what was asked. Once both are there, the driver
   * asks again with what is true then (`present-held`), so it is decided as a request that arrives at that moment is.
   * A newer request replaces it, and it is dropped, not applied, when the person acts first, the run ends, the tab
   * closes, the session leaves the screen, its binding is superseded, or `HELD_REQUEST_TTL_MS` passes.
   */
  readonly held?: Held
  readonly unseen: readonly Browser.TabID[]
  /**
   * Tabs a link opened whose first page has no name of its own yet, as the desktop reports them. The strip sizes a tab
   * by its label, so each keeps its new-tab label until its page names itself, and is relabelled once.
   */
  readonly unnamed: readonly Browser.TabID[]
  /** The person's prompts that wait in the session's inbox, by inbox ID, with how each will be delivered. */
  readonly prompts: Readonly<Record<string, "steer" | "queue">>
  /**
   * The tab an agent's show request selected: in a closed pane, over another tab, or in a session nobody was looking
   * at. Its page stays hidden and its pane takes no input until the delay ends, which runs (`timing`) from the moment
   * the pane shows the tab to the person, so a press already on its way cannot land in it.
   */
  readonly reveal?: { readonly tabID: Browser.TabID; readonly token: number; readonly timing: boolean }
}

/** How long a kept show request may wait for the state it needs before it is dropped. */
export const HELD_REQUEST_TTL_MS = 5_000

/** A kept show request: the binding it came through, the tab, and what it asked. `token` names its expiry timer. */
export type Held = {
  readonly attempt: number
  readonly tabID: Browser.TabID
  readonly reveal: "none" | "tab"
  readonly token: number
}

/**
 * Every attachment of this window, which belongs to its shell session tab rather than the route. `issued` is the last
 * attempt or request id handed out. A Location whose browser RPC is not available blocks only its session.
 */
export type State =
  | {
      readonly status: "open"
      readonly ipc: Ipc
      readonly issued: number
      readonly sessions: Readonly<Record<string, Attachment | undefined>>
    }
  | { readonly status: "disposed" }

export type Event =
  /** The person's prompt entered the session's inbox. Steers, compactions and synthetic items are not reported. */
  | {
      readonly type: "prompt.enqueued"
      readonly sessionKey: string
      readonly id: string
      readonly delivery: "steer" | "queue"
    }
  | {
      readonly type: "inbox.delivery.changed"
      readonly sessionKey: string
      readonly id: string
      readonly delivery: "steer" | "queue"
    }
  | { readonly type: "inbox.delivered" | "inbox.cancelled"; readonly sessionKey: string; readonly id: string }
  | {
      readonly type: "pane.file"
      readonly sessionKey: string
      readonly attempt: number
      readonly path: string
      readonly enabled: boolean
      readonly onScreen: boolean
      readonly room: boolean
      readonly opened: boolean
    }
  | { readonly type: "side.changed"; readonly sessionKey: string; readonly open: boolean; readonly running: boolean }
  | { readonly type: "execution.ended"; readonly sessionKey: string }
  | { readonly type: "activity.seen"; readonly sessionKey: string; readonly tabID: Browser.TabID }
  /** The pane now shows the revealed tab to the person: it is the tab on screen, in a window that is not hidden. */
  | { readonly type: "reveal.drawn"; readonly sessionKey: string; readonly token: number }
  | { readonly type: "reveal.elapsed"; readonly sessionKey: string; readonly token: number }
  /** A kept show request waited `HELD_REQUEST_TTL_MS`. */
  | { readonly type: "held.expired"; readonly sessionKey: string; readonly token: number }
  /** The person no longer sees the session: another one is routed, or the window is hidden or minimized. */
  | { readonly type: "screen.left"; readonly sessionKey: string }
  | {
      readonly type: "pane.activity"
      /**
       * `none`: the tab is only marked. `tab`: the tab is selected, in a closed pane or in an open one that shows
       * another tab (a preview, or a tab the agent opened or focused to show it).
       */
      readonly reveal: "none" | "tab"
      readonly room: boolean
      readonly sessionKey: string
      readonly attempt: number
      readonly tabID: Browser.TabID
      readonly enabled: boolean
      readonly onScreen: boolean
      readonly opened: boolean
      readonly visible: boolean
    }
  | { readonly type: "disposed" }
  | { readonly type: "ipc.changed"; readonly ipc: Ipc }
  | { readonly type: "session.capability.changed"; readonly sessionKey: string }
  | { readonly type: "session.presence"; readonly sessionKey: string; readonly listed: boolean }
  | { readonly type: "session.rebind"; readonly sessionKey: string }
  | {
      readonly type: "session.attached"
      readonly sessionKey: string
      readonly serverID: string
      readonly located: boolean
    }
  | { readonly type: "session.removed"; readonly sessionKeys: readonly string[] }
  | { readonly type: "session.routed"; readonly sessionKey: string | undefined }
  | { readonly type: "session.located"; readonly sessionKey: string; readonly located: boolean }
  /**
   * A user or agent edge asks for the pane: focus, a key, the route, or a Session execution. `takes`: the person came
   * to the session in this window (its route, a prompt, opening its browser), so one another window took comes back
   * here. Focus, a press, a key and an agent's edges do not take: they would fail the other window's commands.
   */
  | { readonly type: "session.wake"; readonly sessionKey: string; readonly takes: boolean }
  /** No desktop holds the session's browser any more: the window that took it let it go. */
  | { readonly type: "session.released"; readonly sessionKey: string }
  /** The person asks to open the browser again, from a pane that said it could not (`sessionUnavailable`). */
  | { readonly type: "session.retry"; readonly sessionKey: string }
  /** The server finished creating the session. */
  | { readonly type: "session.created"; readonly sessionKey: string }
  | {
      readonly type: "session.command"
      readonly sessionKey: string
      readonly action: Browser.Action
      /** The user opened a blank tab, whose pane then focuses the address field. */
      readonly focusAddress: boolean
    }
  | { readonly type: "command.settled"; readonly sessionKey: string; readonly request: number }
  | {
      readonly type: "command.failed"
      readonly sessionKey: string
      /** The binding the command went through; undefined when none could take it. */
      readonly attempt: number | undefined
      readonly request: number
      /** The command that failed, which a notice names and can offer again. */
      readonly action: Browser.Action
      readonly error: string
      /** The pane's Ipc could not answer. */
      readonly unavailable: boolean
    }
  /** The person closed the failure's notice, or its time ran out. */
  | { readonly type: "failure.dismissed"; readonly sessionKey: string; readonly id: number }
  | { readonly type: "address.focused"; readonly sessionKey: string; readonly tabID: Browser.TabID }
  /** The person closed or selected, in the strip, a tab the strip stored and no inventory has named yet. */
  | { readonly type: "strip.tab.closed" | "strip.tab.selected"; readonly sessionKey: string; readonly tabID: string }
  /** The person came to the session: the browser tabs its strip stores now, which may have lost some meanwhile. */
  | { readonly type: "strip.read"; readonly sessionKey: string; readonly stored: readonly string[] }
  | { readonly type: "register.accepted"; readonly sessionKey: string; readonly attempt: number }
  | {
      readonly type: "register.failed"
      readonly sessionKey: string
      readonly attempt: number
      /** The pane's Ipc could not answer. */
      readonly unavailable: boolean
      /** Main closed the binding it took; its closed-state event decides why. */
      readonly closed: boolean
    }
  | { readonly type: "register.timed-out"; readonly sessionKey: string; readonly attempt: number }
  | { readonly type: "retry.due"; readonly sessionKey: string; readonly attempt: number }
  | {
      readonly type: "pane.state"
      readonly sessionKey: string
      readonly attempt: number
      readonly state: Browser.State | null
      readonly error: string | undefined
      /** Tabs a link opened whose pages have no name of their own yet (`Attachment.unnamed`). */
      readonly unnamed?: readonly Browser.TabID[]
      /** The tab this inventory lists for the first time because a page or link opened it, and the tab it stands after. */
      readonly placed?: Placed
      /**
       * The browser tabs the session's strip stores now, when the layout can be read. The strip holds what the host
       * keeps, which can drop a session's tabs without the browser: it gets back every tab this inventory still has.
       */
      readonly stored?: readonly string[]
    }
  | {
      readonly type: "pane.embed"
      readonly sessionKey: string
      readonly attempt: number
      readonly tabID: Browser.TabID
      readonly embed: string
    }
  | {
      readonly type: "pane.focus"
      readonly sessionKey: string
      readonly attempt: number
      readonly tabID: Browser.TabID
    }

export type MachineEffect =
  | { readonly type: "present-file"; readonly sessionKey: string; readonly path: string; readonly select: boolean }
  /** Starts the time after which `held.expired` drops the kept show request. */
  | { readonly type: "expire-held"; readonly sessionKey: string; readonly token: number; readonly delayMs: number }
  /**
   * The state a kept show request waited for is there: the driver sends it again as `pane.activity`, with what is true
   * now for the screen, the pane and the person's setting.
   */
  | {
      readonly type: "present-held"
      readonly sessionKey: string
      readonly attempt: number
      readonly tabID: Browser.TabID
      readonly reveal: "none" | "tab"
    }
  /** Starts the delay after which `reveal.elapsed` shows the revealed page. */
  | { readonly type: "expire-reveal"; readonly sessionKey: string; readonly token: number }
  | {
      readonly type: "open-registration"
      readonly sessionKey: string
      readonly attempt: number
      readonly restore: Browser.State | undefined
    }
  | { readonly type: "close-registration"; readonly sessionKey: string; readonly attempt: number }
  | {
      readonly type: "schedule-register-timeout"
      readonly sessionKey: string
      readonly attempt: number
      readonly delayMs: number
    }
  | { readonly type: "cancel-register-timeout"; readonly sessionKey: string }
  | { readonly type: "schedule-retry"; readonly sessionKey: string; readonly attempt: number; readonly delayMs: number }
  | { readonly type: "cancel-retry"; readonly sessionKey: string }
  | {
      readonly type: "send-command"
      readonly sessionKey: string
      readonly attempt: number
      readonly request: number
      readonly action: Browser.Action
    }
  | {
      readonly type: "reject-command"
      readonly sessionKey: string
      readonly request: number
      readonly action: Browser.Action
      readonly error: string
      readonly unavailable: boolean
    }
  /**
   * Applies an inventory to the strip: closes stored tabs `keep` lacks (only a native inventory prunes, so the desktop
   * decides which tabs exist), then adds `open`: the tabs new since the last mirrored inventory, and the ones the
   * strip lost. Each goes to the end, in order, except the ones `placed` names: a tab a page or link opened stands
   * after the tab it came from, and a lost tab after the tab before it in the inventory.
   */
  | {
      readonly type: "sync-strip"
      readonly sessionKey: string
      readonly keep: readonly Browser.TabID[] | undefined
      readonly open: readonly Browser.TabID[]
      readonly placed?: readonly Placed[]
    }
  | { readonly type: "focus-strip-tab"; readonly sessionKey: string; readonly tabID: Browser.TabID }
  /** Records the session's loaded pages in the browser history, and its tabs for the strip of the next launch. */
  | { readonly type: "record-history"; readonly sessionKey: string }
  /** The session is no longer attached: drop its per-session resources. */
  | { readonly type: "detach"; readonly sessionKey: string }
  | { readonly type: "forget-tabs"; readonly sessionKey: string }

export type Transition = { readonly state: State; readonly effects: readonly MachineEffect[] }

/** The fields of a session ref the selectors read. */
export type Target = {
  readonly key: string
  readonly pending: boolean
  readonly server: { readonly id: string; readonly compatible: boolean }
}

export type Open = Extract<State, { status: "open" }>

export type Bound = Extract<Phase, { status: "registering" | "ready" }>

export type SessionEvent = Exclude<
  Event,
  { type: "disposed" | "ipc.changed" | "session.attached" | "session.removed" | "session.routed" }
>

// No attachment shares an object with another, not even an empty one: the model reconciles the state into its store,
// which writes into existing objects in place, so a shared object would carry one session's change into the others.
export const noFocus = (): AddressFocus => ({ status: "none" })

export const noStrip = (): Strip => ({
  located: false,
  mirrored: [],
  closing: [],
  prune: false,
  focus: undefined,
  dismissed: [],
  selected: undefined,
})

export function createInitialState(ipc: Ipc): State {
  return { status: "open", ipc, issued: 0, sessions: {} }
}

export function sessionSupported(state: State, key: string) {
  const phase = attachmentOf(state, key)?.phase

  return state.status === "open" && !(phase?.status === "blocked" && phase.reason === "unsupported")
}

export function attachmentOf(state: State, sessionKey: string) {
  return state.status === "open" ? state.sessions[sessionKey] : undefined
}

/** The desktop answered with an inventory, or took the binding. */
export function sessionAttached(state: State, sessionKey: string) {
  const attachment = attachmentOf(state, sessionKey)

  return !!attachment && (attachment.phase.status === "ready" || attachment.browser !== null)
}

/** Another window took the session's browser. */
export function sessionReplaced(state: State, sessionKey: string) {
  const phase = attachmentOf(state, sessionKey)?.phase

  return phase?.status === "blocked" && phase.reason === "replaced"
}

/**
 * The session's browser can be opened from this window: the desktop answered for it, or another window took it and
 * opening it here takes it back.
 */
export function sessionOpenable(state: State, sessionKey: string) {
  return sessionAttached(state, sessionKey) || sessionReplaced(state, sessionKey)
}

/**
 * The desktop has not answered with its first inventory yet, and is on its way to: the routed session is about to
 * attach, it registered and waits, it waits for the pane's Ipc to start, or it registers again after no more than
 * `PENDING_RETRIES` failures in a row.
 */
export function sessionPending(state: State, target: Target) {
  if (state.status === "disposed") return false
  const attachment = state.sessions[target.key]

  if (!attachment) return target.server.compatible && !target.pending

  if (attachment.browser || attachment.failure) return false
  const phase = attachment.phase

  return (
    phase.status === "ready" ||
    ((phase.status === "registering" || phase.status === "backoff") && phase.attempts <= PENDING_RETRIES) ||
    (phase.status === "suspended" && phase.reason === "ipc" && state.ipc.status === "pending")
  )
}

/**
 * The session's browser could not open, and no inventory says what it had: its server has no browser, or registering
 * failed more than `PENDING_RETRIES` times in a row, while the retries go on. The pane says so in place of the page
 * and offers to try again (`session.retry`), never a loader with no end.
 */
export function sessionUnavailable(state: State, sessionKey: string) {
  const attachment = attachmentOf(state, sessionKey)

  if (!attachment || attachment.browser) return false
  const phase = attachment.phase

  return (
    (phase.status === "blocked" && phase.reason === "unsupported") ||
    ((phase.status === "registering" || phase.status === "backoff") && phase.attempts > PENDING_RETRIES)
  )
}

/**
 * Tab IDs to list in the side panel: the desktop's inventory, limited to tabs stored in the strip. Until the first
 * inventory arrives, the stored tabs, whatever the session's binding does meanwhile, so the strip keeps its tabs and
 * its selection; that inventory then prunes the ones it lacks. A session another window took, or one the server lacks,
 * lists none.
 */
export function sessionTabs(state: State, target: Target, open: readonly string[]) {
  if (state.status === "disposed") return []
  const attachment = state.sessions[target.key]

  // Not attached, as on a server whose version does not work with this app: only a session about to attach lists.
  if (!attachment) return sessionPending(state, target) ? open : []

  if (attachment.browser) return attachment.browser.tabs.flatMap((tab) => (open.includes(tab.id) ? [tab.id] : []))
  const phase = attachment.phase

  return phase.status === "blocked" && phase.reason !== "unsupported" ? [] : open
}

export function sessionBrowser(state: State, sessionKey: string) {
  return attachmentOf(state, sessionKey)?.browser ?? null
}

export function sessionTab(state: State, sessionKey: string, tabID: string) {
  return sessionBrowser(state, sessionKey)?.tabs.find((tab) => tab.id === tabID)
}

/** Whether the tab keeps its new-tab label: a link opened it and its page has no name of its own yet. */
export function tabUnnamed(state: State, sessionKey: string, tabID: string) {
  return attachmentOf(state, sessionKey)?.unnamed.some((id) => id === tabID) ?? false
}

export function unseenActivity(state: State, sessionKey: string, tabID: string) {
  return attachmentOf(state, sessionKey)?.unseen.some((id) => id === tabID) ?? false
}

export function revealGuard(state: State, sessionKey: string, tabID: string) {
  const reveal = attachmentOf(state, sessionKey)?.reveal

  return reveal?.tabID === tabID ? reveal.token : undefined
}

/**
 * Whether the session's attachment has its answer for now: the desktop took it, or it cannot attach until something
 * else happens (the pane does not run, another desktop owns the session, the server has no browser, a retry timer
 * runs). False while a registration, or the pane's Ipc that is still starting, can attach it without anyone acting.
 * A prompt waits on this, so its first step lists the browser tools.
 */
export function sessionSettled(state: State, sessionKey: string) {
  const phase = attachmentOf(state, sessionKey)?.phase

  if (!phase || state.status !== "open") return true

  if (phase.status === "idle" || phase.status === "registering") return false

  if (phase.status !== "suspended") return true

  return phase.reason === "unlisted" || (phase.reason === "ipc" && state.ipc.status !== "pending")
}

/**
 * Whether a prompt to the session waits for its attachment: only while one is in flight and can still succeed, on a
 * session whose server could answer it (`reachable`, see `attachable`). In every other state the prompt goes at once.
 */
export function sessionAttaching(state: State, sessionKey: string, reachable: boolean) {
  return reachable && !sessionSettled(state, sessionKey)
}

export function sessionSuspended(state: State, sessionKey: string) {
  return attachmentOf(state, sessionKey)?.phase.status === "suspended"
}

export function sessionError(state: State, sessionKey: string) {
  return attachmentOf(state, sessionKey)?.failure?.code
}

export function sessionFailure(state: State, sessionKey: string) {
  return attachmentOf(state, sessionKey)?.failure
}

export function sessionEmbed(state: State, sessionKey: string, tabID: string) {
  return attachmentOf(state, sessionKey)?.embeds[tabID]
}

/** The current binding's attempt; a new one, e.g. after a suspension, has no pages for restored tabs yet. */
export function sessionRegistration(state: State, sessionKey: string) {
  const phase = attachmentOf(state, sessionKey)?.phase

  // Registration effects install the IPC handle *after* publishing the registering state. Only acceptance
  // can wake the visible tab's loader: reading the Map while registering can consume the attempt too early.
  return phase?.status === "ready" ? phase.attempt : undefined
}

/** The blank tab the user just opened, whose pane focuses the address field once it shows it. */
export function addressFocusTab(state: State, sessionKey: string) {
  const focus = attachmentOf(state, sessionKey)?.addressFocus

  return focus?.status === "ready" ? focus.tabID : undefined
}
