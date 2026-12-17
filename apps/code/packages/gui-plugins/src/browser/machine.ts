import type { Browser } from "@mdevs/mai-plugin-browser/rpc"

/** How long a registration waits for main's answer, above main's own 15 s attach timeout. */
import {
  REGISTER_TIMEOUT_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  Ipc,
  Phase,
  Placed,
  Strip,
  AddressFocus,
  Attachment,
  HELD_REQUEST_TTL_MS,
  State,
  Event,
  MachineEffect,
  Transition,
  Open,
  Bound,
  SessionEvent,
  noFocus,
  noStrip,
} from "./machine-types"
export * from "./machine-types"

export function transition(state: State, event: Event): Transition {
  if (state.status === "disposed") return { state, effects: [] }

  if (event.type === "disposed") return dispose(state)

  if (event.type === "ipc.changed") return ipcChanged(state, event.ipc)

  if (event.type === "session.attached") return attached(state, event)

  if (event.type === "session.removed") return removed(state, event.sessionKeys)

  if (event.type === "session.routed") return routed(state, event.sessionKey)
  const attachment = state.sessions[event.sessionKey]

  if (!attachment) return { state, effects: [] }

  return session(state, event.sessionKey, attachment, event)
}

function dispose(state: Open): Transition {
  return {
    state: { status: "disposed" },
    effects: [...listed(state.sessions).flatMap(([key, attachment]) => [...stop(key, attachment.phase), detach(key)])],
  }
}

// The pane's Ipc goes away while its main plugin reloads or is not active, taking every binding with it. Each
// attachment keeps its tabs and registers again once the Ipc is back, without a retry timer.
function ipcChanged(state: Open, ipc: Ipc): Transition {
  const previous = state.ipc

  if (
    previous.status === ipc.status &&
    (previous.status !== "active" || ipc.status !== "active" || previous.generation === ipc.generation)
  )
    return { state, effects: [] }
  const restarted = previous.status === "active"

  return listed(state.sessions).reduce<Transition & { state: Open }>(
    (result, [key, attachment]) => {
      const phase = attachment.phase
      const bound = phase.status === "registering" || phase.status === "ready" || phase.status === "backoff"
      const lost = phase.status === "suspended" && phase.reason === "ipc"

      if (ipc.status !== "active") {
        if (!bound) return result

        return put(result.state, key, suspend(attachment, "ipc"), [...result.effects, ...stop(key, phase)])
      }

      if (!lost && !(restarted && bound)) return result
      const attempt = result.state.issued + 1

      return put(
        result.state,
        key,
        { ...attachment, phase: { status: "registering", attempt, attempts: 0 }, embeds: {}, failure: undefined },
        [...result.effects, ...stop(key, phase), ...register(key, attempt, attachment.browser)],
        attempt,
      )
    },
    { state: { ...state, ipc }, effects: [] },
  )
}

function attached(state: Open, event: Extract<Event, { type: "session.attached" }>): Transition {
  if (state.sessions[event.sessionKey]) return { state, effects: [] }

  return put(state, event.sessionKey, {
    serverID: event.serverID,
    phase: { status: "idle" },
    browser: null,
    embeds: {},
    failure: undefined,
    strip: { ...noStrip(), located: event.located },
    addressFocus: noFocus(),
    side: "unobserved",
    shown: false,
    unseen: [],
    unnamed: [],
    prompts: {},
  })
}

function removed(state: Open, sessionKeys: readonly string[]): Transition {
  const gone = listed(state.sessions).filter((entry) => sessionKeys.includes(entry[0]))

  if (gone.length === 0) return { state, effects: [] }

  return {
    state: {
      ...state,
      sessions: Object.fromEntries(listed(state.sessions).filter((entry) => !sessionKeys.includes(entry[0]))),
    },
    effects: gone.flatMap(([key, attachment]) => [
      ...stop(key, attachment.phase),
      { type: "forget-tabs" as const, sessionKey: key },
      detach(key),
    ]),
  }
}

// A blank tab the user opened in one session must not take the address focus when another session shows a blank tab.
function routed(state: Open, sessionKey: string | undefined): Transition {
  const reset = listed(state.sessions).filter(
    ([key, attachment]) => key !== sessionKey && attachment.addressFocus.status !== "none",
  )

  if (reset.length === 0) return { state, effects: [] }

  return {
    state: {
      ...state,
      sessions: {
        ...state.sessions,
        ...Object.fromEntries(reset.map(([key, attachment]) => [key, { ...attachment, addressFocus: noFocus() }])),
      },
    },
    effects: [],
  }
}

function session(state: Open, key: string, attachment: Attachment, event: SessionEvent): Transition {
  const phase = attachment.phase

  switch (event.type) {
    case "prompt.enqueued":
      return put(state, key, { ...attachment, prompts: { ...attachment.prompts, [event.id]: event.delivery } })
    case "inbox.delivery.changed": {
      if (!(event.id in attachment.prompts) || attachment.prompts[event.id] === event.delivery)
        return { state, effects: [] }

      return put(state, key, { ...attachment, prompts: { ...attachment.prompts, [event.id]: event.delivery } })
    }

    case "inbox.delivered":
    case "inbox.cancelled": {
      if (!(event.id in attachment.prompts)) return { state, effects: [] }
      // Only the person's next queued prompt starts over. A steer belongs to the run whose pane they closed.
      const next =
        event.type === "inbox.delivered" && attachment.prompts[event.id] === "queue" && attachment.side === "dismissed"

      return put(state, key, {
        ...attachment,
        side: next ? "closed" : attachment.side,
        // Their queued prompt is the next run, which has shown nothing yet.
        shown: event.type === "inbox.delivered" && attachment.prompts[event.id] === "queue" ? false : attachment.shown,
        prompts: Object.fromEntries(Object.entries(attachment.prompts).filter(([id]) => id !== event.id)),
      })
    }

    case "side.changed": {
      // Closing a pane that showed nothing of the agent's in this run, such as one the person opened to look at
      // something else, is not an answer to the agent: its next show request still opens the pane.
      const dismissed =
        event.running && (attachment.side === "dismissed" || (attachment.side === "open" && attachment.shown))
      const side = event.open ? "open" : dismissed ? "dismissed" : "closed"

      if (side === attachment.side) return { state, effects: [] }

      // The person closed the pane: a show request kept from before that does not open it again.
      const held = attachment.side === "open" && !event.open ? undefined : attachment.held

      return put(state, key, { ...attachment, side, held, reveal: event.open ? attachment.reveal : undefined })
    }

    case "execution.ended":
      // A show request kept from the run that ended, or was stopped, does not land after it.
      if (attachment.side !== "dismissed" && !attachment.shown) return unhold(state, key, attachment)

      return put(state, key, {
        ...attachment,
        held: undefined,
        side: attachment.side === "dismissed" ? "closed" : attachment.side,
        shown: false,
      })
    case "held.expired":
      return attachment.held?.token === event.token ? unhold(state, key, attachment) : { state, effects: [] }
    case "screen.left":
      return unhold(state, key, attachment)
    case "reveal.drawn": {
      const reveal = attachment.reveal

      if (!reveal || reveal.token !== event.token || reveal.timing) return { state, effects: [] }

      return put(state, key, { ...attachment, reveal: { ...reveal, timing: true } }, [
        { type: "expire-reveal", sessionKey: key, token: reveal.token },
      ])
    }

    case "reveal.elapsed":
      return attachment.reveal?.token === event.token
        ? put(state, key, { ...attachment, reveal: undefined })
        : { state, effects: [] }
    case "activity.seen":
      return attachment.unseen.includes(event.tabID)
        ? put(state, key, { ...attachment, unseen: attachment.unseen.filter((id) => id !== event.tabID) })
        : { state, effects: [] }
    case "pane.file": {
      // Only the routed session has a file panel, which holds its own write until the session's location is known.
      if (!current(phase, event.attempt) || !event.onScreen) return { state, effects: [] }
      // A file preview is a show request: it takes the pane even when another tab is selected there.
      const select = event.room && event.enabled && attachment.side !== "dismissed"
      const effects: MachineEffect[] = [{ type: "present-file", sessionKey: key, path: event.path, select }]

      return select && !attachment.shown ? put(state, key, { ...attachment, shown: true }, effects) : { state, effects }
    }

    case "pane.activity":
      return current(phase, event.attempt) ? present(state, key, attachment, event) : { state, effects: [] }

    case "session.capability.changed":
      if (phase.status !== "blocked" || phase.reason !== "unsupported") return { state, effects: [] }

      return wake(state, key, suspend(attachment, "idle"), false, false)
    case "session.presence":
      if (event.listed)
        return phase.status === "suspended" && phase.reason === "unlisted"
          ? wake(state, key, suspend(attachment, "idle"), false, false)
          : { state, effects: [] }

      if (phase.status === "suspended" && phase.reason === "unlisted") return { state, effects: [] }

      return put(state, key, suspend(attachment, "unlisted"), stop(key, phase))
    case "session.rebind": {
      if (phase.status === "suspended" && phase.reason === "unlisted") return { state, effects: [] }
      const next = wake(state, key, suspend(attachment, "idle"), false, false)

      return { ...next, effects: [...stop(key, phase), ...next.effects] }
    }

    case "session.retry": {
      // A registration is already under way: it only counts the failures in a row from the start again.
      if (phase.status === "registering")
        return phase.attempts === 0
          ? { state, effects: [] }
          : put(state, key, { ...attachment, phase: { ...phase, attempts: 0 } })

      if (phase.status !== "backoff" && !(phase.status === "blocked" && phase.reason === "unsupported"))
        return { state, effects: [] }
      // Registers now, in place of a retry timer.
      const next = wake(state, key, suspend(attachment, "idle"), false, false)

      return { ...next, effects: [...stop(key, phase), ...next.effects] }
    }

    case "session.located":
      return located(state, key, attachment, event.located)
    case "session.wake":
      return wake(state, key, attachment, false, event.takes)
    case "session.released":
      // Only a session another window took: a pane the server suspended stays so until something asks for it.
      return phase.status === "blocked" && phase.reason === "replaced"
        ? wake(state, key, attachment, false, true)
        : { state, effects: [] }
    case "session.created":
      return wake(state, key, attachment, true, false)
    case "session.command": {
      const reveal = attachment.reveal

      // Selecting the revealed tab in the strip answers with tabs.focus for it, which is the reveal itself, not the
      // person.
      if (reveal && event.action.type === "tabs.focus" && event.action.tabID === reveal.tabID)
        return command(state, key, attachment, event)

      // The person's own command ends the guard, so their navigation or tab switch is never held back, and a show
      // request kept from before it does not take the pane from what they just chose.
      if (!reveal && !attachment.held) return command(state, key, attachment, event)

      return command(state, key, { ...attachment, reveal: undefined, held: undefined }, event)
    }

    case "command.settled": {
      const focus = attachment.addressFocus
      const answered = closeAnswered(attachment, event.request)

      if (focus.status !== "opening" || focus.request !== event.request)
        return answered === attachment ? { state, effects: [] } : put(state, key, answered)

      return put(state, key, { ...answered, addressFocus: { ...focus, settled: true } })
    }

    case "command.failed":
      return commandFailed(state, key, closeAnswered(attachment, event.request), event)
    case "failure.dismissed":
      return attachment.failure?.id === event.id
        ? put(state, key, { ...attachment, failure: undefined })
        : { state, effects: [] }
    case "address.focused": {
      if (attachment.addressFocus.status !== "ready" || attachment.addressFocus.tabID !== event.tabID)
        return { state, effects: [] }

      return put(state, key, { ...attachment, addressFocus: noFocus() })
    }

    case "strip.read": {
      const strip = attachment.strip

      if (!strip.located || !attachment.browser) return { state, effects: [] }
      const ids = attachment.browser.tabs.map((tab) => tab.id)

      return { state, effects: sync(key, ids, strip.mirrored, false, undefined, lost(strip, ids, event.stored)) }
    }

    case "strip.tab.closed": {
      const strip = attachment.strip

      // With an inventory the tab is known, and its close is a command, or gone, and there is nothing to close.
      if (attachment.browser || strip.dismissed.includes(event.tabID)) return { state, effects: [] }

      return put(state, key, {
        ...attachment,
        strip: {
          ...strip,
          dismissed: [...strip.dismissed, event.tabID],
          selected: strip.selected === event.tabID ? undefined : strip.selected,
        },
      })
    }

    case "strip.tab.selected": {
      if (attachment.browser || attachment.strip.selected === event.tabID) return { state, effects: [] }

      return put(state, key, { ...attachment, strip: { ...attachment.strip, selected: event.tabID } })
    }

    case "register.accepted": {
      if (phase.status !== "registering" || phase.attempt !== event.attempt) return { state, effects: [] }

      return put(state, key, { ...attachment, phase: { status: "ready", attempt: phase.attempt } }, [
        { type: "cancel-register-timeout", sessionKey: key },
      ])
    }

    case "register.failed": {
      if (phase.status !== "registering" || phase.attempt !== event.attempt) return { state, effects: [] }

      if (event.unavailable) return put(state, key, suspend(attachment, "ipc"), stop(key, phase))

      // Main closed a binding it took; its closed-state event decides, and the register timeout bounds the wait.
      if (event.closed) return { state, effects: [] }

      return backoff(state, key, attachment, phase)
    }

    case "register.timed-out": {
      if (phase.status !== "registering" || phase.attempt !== event.attempt) return { state, effects: [] }

      return backoff(state, key, attachment, phase)
    }

    case "retry.due": {
      if (phase.status !== "backoff" || phase.attempt !== event.attempt) return { state, effects: [] }

      if (state.ipc.status !== "active") return put(state, key, suspend(attachment, "ipc"))
      const attempt = state.issued + 1

      return put(
        state,
        key,
        {
          ...attachment,
          phase: { status: "registering", attempt, attempts: phase.attempts },
          embeds: {},
          failure: undefined,
        },
        register(key, attempt, attachment.browser),
        attempt,
      )
    }

    case "pane.state":
      return paneState(state, key, attachment, event)
    case "pane.embed": {
      if (!current(phase, event.attempt) || attachment.embeds[event.tabID] === event.embed)
        return { state, effects: [] }

      return put(state, key, { ...attachment, embeds: { ...attachment.embeds, [event.tabID]: event.embed } })
    }

    case "pane.focus": {
      if (!current(phase, event.attempt)) return { state, effects: [] }

      // Focus requests write to the owning session's strip even while another shell tab is routed, so the side panel
      // and browser tab are already selected when the user returns to it.
      if (attachment.strip.located)
        return { state, effects: [{ type: "focus-strip-tab", sessionKey: key, tabID: event.tabID }] }

      return put(state, key, { ...attachment, strip: { ...attachment.strip, focus: event.tabID } })
    }
  }
}

// The strip must be writable and the inventory must carry the tab before a show request can be decided.
function presentable(attachment: Attachment, tabID: Browser.TabID) {
  return attachment.strip.located && !!attachment.browser?.tabs.some((tab) => tab.id === tabID)
}

// Decides what an agent's activity does to the pane, from what the event says is true now. A request that arrives
// before the strip or its tab's inventory is kept as asked, with a bound, and nothing is dropped for arriving first.
function present(
  state: Open,
  key: string,
  attachment: Attachment,
  event: Extract<Event, { type: "pane.activity" }>,
): Transition {
  if (!presentable(attachment, event.tabID)) {
    const token = state.issued + 1
    const held = { attempt: event.attempt, tabID: event.tabID, reveal: event.reveal, token }

    return put(
      state,
      key,
      { ...attachment, held },
      [{ type: "expire-held", sessionKey: key, token, delayMs: HELD_REQUEST_TTL_MS }],
      token,
    )
  }

  // A newer request replaces a kept one.
  const settled = attachment.held ? { ...attachment, held: undefined } : attachment
  const unchanged = settled === attachment ? { state, effects: [] } : put(state, key, settled)

  // Off screen only a preview acts: its tab is selected in the session's strip, so it shows when the person returns.
  if (!event.onScreen && event.reveal !== "tab") return unchanged

  // The agent worked in the tab the person is looking at. The strip's selected tab is not on show while its pane is
  // closed.
  if (event.onScreen && event.opened && event.visible)
    return settled.shown ? unchanged : put(state, key, { ...settled, shown: true })
  const marked = settled.unseen.includes(event.tabID) ? settled.unseen : [...settled.unseen, event.tabID]

  const select =
    event.enabled && settled.side !== "dismissed" && (!event.onScreen || (event.room && event.reveal === "tab"))

  if (!select) return marked === settled.unseen ? unchanged : put(state, key, { ...settled, unseen: marked })
  const focus: MachineEffect = { type: "focus-strip-tab", sessionKey: key, tabID: event.tabID }
  const token = state.issued + 1
  const reveal = { token, tabID: event.tabID, timing: false }

  // Nobody is looking: the tab waits selected, with its mark. Its guard waits too, since the person may be back before
  // the selection lands. The delay starts only when the pane shows them the tab, so it costs nothing until then.
  if (!event.onScreen) return put(state, key, { ...settled, unseen: marked, reveal }, [focus], token)

  return put(state, key, { ...settled, shown: true, reveal }, [focus], token)
}

// Drops a kept show request without applying it.
function unhold(state: Open, key: string, attachment: Attachment): Transition {
  return attachment.held ? put(state, key, { ...attachment, held: undefined }) : { state, effects: [] }
}

// The state a kept request waited for may be there now. It is not decided here from what was true when it arrived:
// the driver sends it again with what is true now. One that came through a binding since superseded is dropped.
function settle(result: { readonly state: Open; readonly effects: readonly MachineEffect[] }, key: string): Transition {
  const attachment = result.state.sessions[key]
  const held = attachment?.held

  if (!attachment || !held) return result

  if (!current(attachment.phase, held.attempt)) {
    const dropped = unhold(result.state, key, attachment)

    return { state: dropped.state, effects: result.effects }
  }

  if (!presentable(attachment, held.tabID)) return result
  const landed = unhold(result.state, key, attachment)

  return {
    state: landed.state,
    effects: [
      ...result.effects,
      { type: "present-held", sessionKey: key, attempt: held.attempt, tabID: held.tabID, reveal: held.reveal },
    ],
  }
}

// Writes held while the session's location was unknown land once the server reports it. A held focus lands only for
// a tab the desktop still has.
function located(state: Open, key: string, attachment: Attachment, value: boolean): Transition {
  const strip = attachment.strip

  if (strip.located === value) return { state, effects: [] }

  if (!value) return put(state, key, { ...attachment, strip: { ...strip, located: false } })
  const ids = attachment.browser?.tabs.map((tab) => tab.id)
  const focus = strip.focus

  return settle(
    put(
      state,
      key,
      { ...attachment, strip: { ...strip, located: true, mirrored: ids ?? [], prune: false, focus: undefined } },
      [
        ...(ids ? sync(key, ids, strip.mirrored, strip.prune) : []),
        ...(focus && ids?.includes(focus) ? [{ type: "focus-strip-tab" as const, sessionKey: key, tabID: focus }] : []),
      ],
    ),
    key,
  )
}

// Passive edges wake an idle or suspended pane without bypassing transport backoff or duplicating a binding. Only the
// server creating the session lifts `missing`. Only a wake that `takes` lifts `replaced`: the other window may be
// long closed, and a block nothing lifts leaves the session without a browser for as long as the app runs.
function wake(state: Open, key: string, attachment: Attachment, created: boolean, takes: boolean): Transition {
  const phase = attachment.phase

  if (phase.status === "suspended" && phase.reason === "unlisted") return { state, effects: [] }

  if (phase.status === "registering" || phase.status === "ready" || phase.status === "backoff")
    return { state, effects: [] }

  if (phase.status === "blocked" && !(phase.reason === "replaced" ? takes : created)) return { state, effects: [] }

  if (state.ipc.status !== "active") {
    if (phase.status === "suspended" && phase.reason === "ipc") return { state, effects: [] }

    return put(state, key, suspend(attachment, "ipc"))
  }

  const attempt = state.issued + 1
  const restore = phase.status === "blocked" ? null : attachment.browser

  return put(
    state,
    key,
    { ...attachment, phase: { status: "registering", attempt, attempts: 0 }, embeds: {}, failure: undefined },
    register(key, attempt, restore),
    attempt,
  )
}

// A command wakes its attachment once and is never replayed. Backoff and blocked bindings answer at once without
// registering, so repeated commands cannot bypass the retry timer.
function command(
  state: Open,
  key: string,
  attachment: Attachment,
  event: Extract<Event, { type: "session.command" }>,
): Transition {
  const phase = attachment.phase
  const request = state.issued + 1

  const focus: AddressFocus = event.focusAddress
    ? { status: "opening", request, known: attachment.browser?.tabs.map((tab) => tab.id) ?? [], settled: false }
    : attachment.addressFocus

  // The strip dropped a tab the person closes there at once. Until the desktop answers, no inventory puts it back.
  const strip =
    event.action.type === "tabs.close"
      ? { ...attachment.strip, closing: [...attachment.strip.closing, { tabID: event.action.tabID, request }] }
      : attachment.strip

  if (phase.status === "registering" || phase.status === "ready")
    return put(
      state,
      key,
      { ...attachment, failure: undefined, addressFocus: focus, strip },
      [{ type: "send-command", sessionKey: key, attempt: phase.attempt, request, action: event.action }],
      request,
    )

  // No binding takes the command now. A close is kept, as for a saved tab, and reaches the desktop with its next
  // inventory, so the tab the person closed does not come back.
  const kept =
    event.action.type === "tabs.close" && !attachment.strip.dismissed.includes(event.action.tabID)
      ? { ...attachment.strip, dismissed: [...attachment.strip.dismissed, event.action.tabID] }
      : attachment.strip

  if (
    phase.status === "backoff" ||
    phase.status === "blocked" ||
    (phase.status === "suspended" && phase.reason === "unlisted")
  ) {
    const error =
      phase.status === "blocked" && phase.reason === "replaced" ? "browser.pane.replaced" : "browser.pane.unavailable"

    return put(
      state,
      key,
      { ...attachment, failure: undefined, addressFocus: noFocus(), strip: kept },
      [{ type: "reject-command", sessionKey: key, request, action: event.action, error, unavailable: false }],
      request,
    )
  }

  // An unreachable pane is suspended, not a failed request.
  if (state.ipc.status !== "active")
    return put(
      state,
      key,
      { ...suspend(attachment, "ipc"), addressFocus: noFocus(), strip: kept },
      [
        {
          type: "reject-command",
          sessionKey: key,
          request,
          action: event.action,
          error: "browser.pane.unavailable",
          unavailable: true,
        },
      ],
      request,
    )
  const attempt = request + 1

  return put(
    state,
    key,
    {
      ...attachment,
      phase: { status: "registering", attempt, attempts: 0 },
      embeds: {},
      failure: undefined,
      addressFocus: focus,
      strip,
    },
    [
      ...register(key, attempt, attachment.browser),
      { type: "send-command", sessionKey: key, attempt, request, action: event.action },
    ],
    attempt,
  )
}

function commandFailed(
  state: Open,
  key: string,
  attachment: Attachment,
  event: Extract<Event, { type: "command.failed" }>,
): Transition {
  // A tab that never opened has no address field to focus.
  const focus =
    attachment.addressFocus.status === "opening" && attachment.addressFocus.request === event.request
      ? noFocus()
      : attachment.addressFocus

  if (event.unavailable) {
    const phase = event.attempt === undefined ? undefined : current(attachment.phase, event.attempt)

    if (phase) return put(state, key, suspend(attachment, "ipc"), stop(key, phase))

    if (focus === attachment.addressFocus && attachment === state.sessions[key]) return { state, effects: [] }

    return put(state, key, { ...attachment, addressFocus: focus })
  }

  const replaced = attachment.phase.status === "blocked" && attachment.phase.reason === "replaced"

  return put(state, key, {
    ...attachment,
    failure: { id: event.request, code: replaced ? "browser.pane.replaced" : event.error, action: event.action },
    addressFocus: focus,
  })
}

function paneState(
  state: Open,
  key: string,
  attachment: Attachment,
  event: Extract<Event, { type: "pane.state" }>,
): Transition {
  const phase = current(attachment.phase, event.attempt)

  if (!phase) return { state, effects: [] }

  // RPC registration belongs to a Location. A cold project says nothing about the other projects on its server.
  if (event.error === "browser.pane.unsupported") {
    return put(
      state,
      key,
      { ...attachment, phase: { status: "blocked", reason: "unsupported" }, embeds: {} },
      stop(key, phase),
    )
  }

  if (event.error === "browser.pane.replaced" || event.error === "browser.pane.missing") {
    const replaced = event.error === "browser.pane.replaced"

    return put(
      state,
      key,
      {
        ...attachment,
        phase: { status: "blocked", reason: replaced ? "replaced" : "missing" },
        browser: null,
        embeds: {},
        failure: replaced ? { id: state.issued + 1, code: "browser.pane.replaced", action: undefined } : undefined,
        strip: { ...noStrip(), located: attachment.strip.located },
        addressFocus: noFocus(),
      },
      stop(key, phase),
      replaced ? state.issued + 1 : undefined,
    )
  }

  // Main closed the binding, or never took it. Keep the tabs and register again with backoff.
  if (event.error === "browser.pane.registration.closed")
    return backoff(state, key, event.state ? { ...attachment, browser: event.state } : attachment, phase)

  // Idle eviction has no retry timer: a user or Session execution wakes it on demand.
  if (event.error === "browser.pane.suspended") {
    const browser = event.state ?? attachment.browser
    const mirrored = event.state ? mirror(key, attachment.strip, browser, false, undefined, event.stored) : undefined

    return put(state, key, { ...suspend(attachment, "idle", browser), strip: mirrored?.strip ?? attachment.strip }, [
      ...stop(key, phase),
      ...(mirrored?.effects ?? []),
    ])
  }

  // What the person did to saved tabs before this inventory named them reaches the desktop now, as their commands:
  // a tab they closed closes there and is not mirrored back, and the one they selected comes to the front.
  const strip = attachment.strip
  const dismissed = event.state?.tabs.flatMap((tab) => (strip.dismissed.includes(tab.id) ? [tab.id] : [])) ?? []
  const selected = event.state?.tabs.find((tab) => tab.id === strip.selected)?.id

  const early: Browser.Action[] = [
    ...dismissed.map((tabID) => ({ type: "tabs.close" as const, tabID })),
    ...(selected && selected !== event.state?.focusedTabID ? [{ type: "tabs.focus" as const, tabID: selected }] : []),
  ]

  // An inventory that repeats the error it reported last is the same failure, not a new one to read again.
  const repeated = attachment.failure?.action === undefined && attachment.failure?.code === event.error

  const failure =
    event.error === undefined || repeated
      ? moved(attachment, event.state)
        ? undefined
        : attachment.failure
      : { id: state.issued + 1, code: event.error, action: undefined }

  // A tab the desktop had and has no more closed: a show request kept for it has nothing to show.
  const closed =
    !!attachment.held &&
    !!attachment.browser?.tabs.some((tab) => tab.id === attachment.held?.tabID) &&
    !event.state?.tabs.some((tab) => tab.id === attachment.held?.tabID)

  const issued = failure === attachment.failure ? state.issued : state.issued + 1

  const mirrored = mirror(
    key,
    {
      ...strip,
      mirrored: [...strip.mirrored, ...dismissed],
      // The closes sent below, each under the request it goes out with.
      closing: [...strip.closing, ...dismissed.map((tabID, index) => ({ tabID, request: issued + index + 1 }))],
      dismissed: [],
      selected: undefined,
    },
    event.state,
    true,
    event.placed,
    event.stored,
  )

  // The strip gets the inventory's tabs first, so a kept request selects a tab the strip already has.
  return settle(
    put(
      state,
      key,
      {
        ...attachment,
        held: closed ? undefined : attachment.held,
        phase: { status: "ready", attempt: phase.attempt },
        browser: event.state,
        unseen: attachment.unseen.filter((id) => event.state?.tabs.some((tab) => tab.id === id)),
        unnamed: sameIDs(attachment.unnamed, event.unnamed ?? []) ? attachment.unnamed : (event.unnamed ?? []),
        failure,
        strip: mirrored.strip,
        addressFocus: follow(attachment.addressFocus, event.state),
      },
      [
        ...(phase.status === "registering" ? [{ type: "cancel-register-timeout" as const, sessionKey: key }] : []),
        // The saved tabs follow the inventory before the strip does, so a tab the strip drops for it is forgotten by
        // then, not offered as one the person closed.
        ...(event.state ? [{ type: "record-history" as const, sessionKey: key }] : []),
        ...mirrored.effects,
        ...early.map((action, index) => ({
          type: "send-command" as const,
          sessionKey: key,
          attempt: phase.attempt,
          request: issued + index + 1,
          action,
        })),
      ],
      issued + early.length,
    ),
    key,
  )
}

// A failed command names a tab's page. Once that tab shows another document, or is gone, the failure is about a page
// the person no longer sees.
function moved(attachment: Attachment, browser: Browser.State | null) {
  const action = attachment.failure?.action

  if (!action || !("tabID" in action)) return false
  const generation = (state: Browser.State | null) => state?.tabs.find((tab) => tab.id === action.tabID)?.generation

  return generation(attachment.browser) !== generation(browser)
}

function backoff(state: Open, key: string, attachment: Attachment, phase: Bound): Transition {
  const prior = phase.status === "registering" ? phase.attempts : 0
  const attempt = state.issued + 1

  return put(
    state,
    key,
    {
      ...attachment,
      phase: { status: "backoff", attempt, attempts: prior + 1 },
      embeds: {},
      failure: undefined,
      addressFocus: noFocus(),
    },
    [
      ...stop(key, phase),
      {
        type: "schedule-retry",
        sessionKey: key,
        attempt,
        delayMs: Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** prior),
      },
    ],
    attempt,
  )
}

// Mirrors an inventory into the strip: the tabs new since the last mirrored inventory are added, and the ones the
// strip lost (`lost`), but not a tab the person just closed there, before the desktop confirms. Only a native
// inventory prunes; suspended and restoring states keep the tabs they will restore. While the strip cannot be written,
// the prune waits for the location.
function mirror(
  key: string,
  strip: Strip,
  browser: Browser.State | null,
  native: boolean,
  placed?: Placed,
  stored?: readonly string[],
) {
  if (!browser) return { strip: { ...noStrip(), located: strip.located }, effects: [] }
  const ids = browser.tabs.map((tab) => tab.id)

  if (!strip.located)
    return {
      strip: {
        ...strip,
        prune: strip.prune || native,
        focus: strip.focus && ids.includes(strip.focus) ? strip.focus : undefined,
      },
      effects: [],
    }

  // A tab the inventory leaves out is closed: the desktop answered.
  const closing = strip.closing.every((item) => ids.includes(item.tabID))
    ? strip.closing
    : strip.closing.filter((item) => ids.includes(item.tabID))

  return {
    strip: { ...strip, mirrored: ids, closing },
    effects: sync(key, ids, strip.mirrored, native, placed, lost({ ...strip, closing }, ids, stored)),
  }
}

/**
 * The strip shows the desktop's inventory. Tabs the inventory had already and the strip no longer stores were dropped
 * by the host without the browser, as when it forgets the strips of sessions not used for long, or a session returns
 * in another directory: nobody closed them, so the strip gets them back. Only a tab the person closes there stays out.
 */
function lost(strip: Strip, ids: readonly Browser.TabID[], stored: readonly string[] | undefined) {
  if (!stored) return []

  return ids.filter(
    (id) => strip.mirrored.includes(id) && !stored.includes(id) && !strip.closing.some((item) => item.tabID === id),
  )
}

function sync(
  key: string,
  ids: readonly Browser.TabID[],
  mirrored: readonly Browser.TabID[],
  prune: boolean,
  placed?: Placed,
  back: readonly Browser.TabID[] = [],
): MachineEffect[] {
  const open = ids.filter((id) => !mirrored.includes(id) || back.includes(id))

  if (!prune && open.length === 0) return []
  const effect = { type: "sync-strip" as const, sessionKey: key, keep: prune ? ids : undefined, open }

  const places = [
    // Only a tab this inventory adds is placed: one the strip has already stays where the person sees it.
    ...(placed && open.includes(placed.tabID) && !back.includes(placed.tabID) ? [placed] : []),
    // A tab the strip gets back stands where the desktop lists it, after the tab before it.
    ...back.flatMap((tabID) => {
      const after = ids[ids.indexOf(tabID) - 1]

      return after ? [{ tabID, after }] : []
    }),
  ]

  return [places.length > 0 ? { ...effect, placed: places } : effect]
}

// The new tab a user's tabs.open added: blank, it takes the address focus; anything else ends the request. A ready tab
// keeps it until it navigates or closes.
function follow(focus: AddressFocus, browser: Browser.State | null): AddressFocus {
  if (focus.status === "none") return focus
  const tabs = browser?.tabs ?? []

  if (focus.status === "ready") {
    const tab = tabs.find((item) => item.id === focus.tabID)

    return tab && blank(tab) ? focus : noFocus()
  }

  const added = tabs.filter((tab) => !focus.known.includes(tab.id))

  if (added.length === 0) return focus.settled ? noFocus() : focus
  const opened = added.find(blank)

  return opened ? { status: "ready", tabID: opened.id } : noFocus()
}

function blank(tab: Browser.Tab) {
  return !tab.url || tab.url === "about:blank"
}

function suspend(
  attachment: Attachment,
  reason: Extract<Phase, { status: "suspended" }>["reason"],
  browser = attachment.browser,
): Attachment {
  return {
    ...attachment,
    phase: { status: "suspended", reason },
    browser,
    embeds: {},
    failure: undefined,
    addressFocus: noFocus(),
  }
}

function current(phase: Phase, attempt: number) {
  return (phase.status === "registering" || phase.status === "ready") && phase.attempt === attempt ? phase : undefined
}

function register(key: string, attempt: number, browser: Browser.State | null): MachineEffect[] {
  return [
    { type: "open-registration", sessionKey: key, attempt, restore: browser ?? undefined },
    { type: "schedule-register-timeout", sessionKey: key, attempt, delayMs: REGISTER_TIMEOUT_MS },
  ]
}

function stop(key: string, phase: Phase): MachineEffect[] {
  if (phase.status === "registering")
    return [
      { type: "cancel-register-timeout", sessionKey: key },
      { type: "close-registration", sessionKey: key, attempt: phase.attempt },
    ]

  if (phase.status === "ready") return [{ type: "close-registration", sessionKey: key, attempt: phase.attempt }]

  if (phase.status === "backoff") return [{ type: "cancel-retry", sessionKey: key }]

  return []
}

function detach(key: string): MachineEffect {
  return { type: "detach", sessionKey: key }
}

function put(
  state: Open,
  key: string,
  attachment: Attachment,
  effects: readonly MachineEffect[] = [],
  issued = state.issued,
) {
  return { state: { ...state, issued, sessions: { ...state.sessions, [key]: attachment } }, effects }
}

function listed(sessions: Open["sessions"]) {
  return Object.entries(sessions).filter((entry): entry is [string, Attachment] => entry[1] !== undefined)
}

function sameIDs(before: readonly Browser.TabID[], after: readonly Browser.TabID[]) {
  return before.length === after.length && before.every((id, index) => id === after[index])
}

// The desktop answered the close under `request`: the tab is gone, or stays, as a page that asks to be left may.
function closeAnswered(attachment: Attachment, request: number): Attachment {
  const strip = attachment.strip

  if (!strip.closing.some((item) => item.request === request)) return attachment

  return { ...attachment, strip: { ...strip, closing: strip.closing.filter((item) => item.request !== request) } }
}
