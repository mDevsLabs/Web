import { DialogGoUpsell } from "../../component/dialog-go-upsell"
import { type PromptRef } from "../../component/prompt"
import { useUsageAlerts } from "../../component/usage"
import { useSessionFindExperiment } from "../../config"
import { useData } from "../../context/data"
import { useRouteData } from "../../context/route"
import { useStorage } from "../../context/storage"
import { usePromptRestore } from "../../prompt/restore"
import { useDialog } from "../../ui/dialog"
import { useToast } from "../../ui/toast"
import { errorMessage } from "../../util/error"
import { createTimelineAnchors } from "./anchors"
import { findMatches, findParts, findPattern, sameFindMatch, type FindMatch } from "./find"
import { freeLimitReset } from "./notices"
import { type SessionMessageUser } from "@mdevs/mai-client"
import { ScrollBoxRenderable } from "@opentui/core"
import { batch, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js"
import { createStore, reconcile } from "solid-js/store"

import { NAVIGATION_SLACK_ID } from "./constants"

export function createSessionFind(ctx: {
  rows: any
  data: ReturnType<typeof useData>
  route: ReturnType<typeof useRouteData<"session">>
  anchors: ReturnType<typeof createTimelineAnchors>
  getScroll: () => ScrollBoxRenderable
  ensureAllRows: (continuation: () => void) => void
  alignMessage: (messageID: string, top: number) => void
  prompt: () => PromptRef | undefined
}) {
  const { rows, data, route, anchors, getScroll, ensureAllRows, alignMessage, prompt } = ctx
  // Find, like the web app's: plain case-insensitive text over the loaded prompts and assistant
  // text. A new query selects the first match; a selected match that goes away falls back to it.
  const findEnabled = useSessionFindExperiment()
  const [findOpen, setFindOpen] = createSignal(false)
  const [findFocus, setFindFocus] = createSignal(0)
  const [findQuery, setFindQuery] = createSignal("")
  const [findSelected, setFindSelected] = createSignal<FindMatch>()
  const findActivePattern = createMemo(() => (findOpen() ? findPattern(findQuery()) : undefined), undefined, {
    equals: (previous, next) => previous?.source === next?.source,
  })
  // How many matches each rendered part shows, which can differ from its source.
  const [findShown, setFindShown] = createStore<Record<string, { source: string; text: string; count: number }>>({})
  const findList = createMemo(() => {
    const pattern = findActivePattern()
    if (!pattern) return []
    return findMatches(
      findParts(rows, (messageID) => data.session.message.get(route.sessionID, messageID)),
      pattern,
      (part) => {
        const shown = findShown[`${part.messageID}:${part.partID}`]
        return shown?.source === pattern.source && shown.text === part.text ? shown.count : undefined
      },
    )
  })
  const findIndex = createMemo(() =>
    Math.max(
      0,
      findList().findIndex((match) => sameFindMatch(match, findSelected())),
    ),
  )
  const findCurrent = () => findList()[findIndex()]
  // The match a reveal is waiting for, and where a part last rendered the current match.
  let findSeek: FindMatch | undefined
  let findSpot: { match: FindMatch; pattern: RegExp; row: () => number | undefined } | undefined

  // Every row mounts, so each part counts what it shows, even when no source has a match.
  const revealFind = (match: FindMatch | undefined) => {
    findSeek = match
    if (findActivePattern()) ensureAllRows(() => match && locateFind(match))
  }
  const locateFind = (match: FindMatch) => {
    if (findSeek !== match || !getScroll() || getScroll().isDestroyed) return
    const spot = findSpot
    const row =
      spot && sameFindMatch(spot.match, match) && spot.pattern === findActivePattern() ? spot.row() : undefined
    if (row !== undefined) {
      findSeek = undefined
      centerFind(match.messageID, row)
      return
    }
    // Until the match's block paints and reports its row, bring the part on screen.
    const anchor = anchors.get({ type: "part", ref: { messageID: match.messageID, partID: match.partID } })
    if (!anchor) return
    const viewport = getScroll().viewport
    if (anchor.node.y + anchor.node.height > viewport.y && anchor.node.y < viewport.y + viewport.height) return
    centerFind(match.messageID, anchor.node.y)
  }
  const centerFind = (messageID: string, y: number) => {
    const slack = getScroll().getRenderable(NAVIGATION_SLACK_ID)?.height ?? 0
    const top = getScroll().scrollTop + y - getScroll().viewport.y - Math.floor(getScroll().viewport.height / 2)
    alignMessage(messageID, Math.max(0, Math.min(top, getScroll().scrollHeight - slack - getScroll().viewport.height)))
  }
  const searchFind = (value: string) => {
    const previous = findActivePattern()
    batch(() => {
      setFindQuery(value)
      // Whitespace or case changes keep the current match.
      if (findActivePattern() === previous) return
      setFindSelected(undefined)
      revealFind(findCurrent())
    })
  }
  const moveFind = (delta: 1 | -1) => {
    const list = findList()
    if (list.length === 0) return
    const next = list[(findIndex() + delta + list.length) % list.length]
    batch(() => {
      setFindSelected(next)
      revealFind(next)
    })
  }
  // Parts recount once they render, which can change the current match without a key press.
  createEffect(
    on(
      findCurrent,
      (match, previous) => {
        if (!sameFindMatch(match, previous) && !sameFindMatch(match, findSeek)) revealFind(match)
      },
      { defer: true },
    ),
  )
  // The prompt refocuses itself once it is visible again.
  const closeFind = () => {
    findSeek = undefined
    batch(() => {
      setFindOpen(false)
      setFindQuery("")
      setFindSelected(undefined)
      setFindShown(reconcile({}))
    })
  }
  // Find lives in the prompt's place, so a permission, form or composer that replaces the prompt closes it.
  createEffect(
    on(prompt, (ref) => {
      if (!ref && findOpen()) closeFind()
    }),
  )

  return {
    findEnabled,
    findOpen,
    setFindOpen,
    findFocus,
    setFindFocus,
    findQuery,
    setFindQuery,
    findSelected,
    setFindSelected,
    findActivePattern,
    findShown,
    setFindShown,
    findList,
    findIndex,
    findCurrent,
    get findSeek() {
      return findSeek
    },
    set findSeek(v: FindMatch | undefined) {
      findSeek = v
    },
    get findSpot() {
      return findSpot
    },
    set findSpot(v: { match: FindMatch; pattern: RegExp; row: () => number | undefined } | undefined) {
      findSpot = v
    },
    revealFind,
    locateFind,
    centerFind,
    searchFind,
    moveFind,
    closeFind,
  }
}

export function registerSessionUpsell(ctx: {
  dialog: ReturnType<typeof useDialog>
  storage: ReturnType<typeof useStorage>
  data: ReturnType<typeof useData>
  route: ReturnType<typeof useRouteData<"session">>
  messages: () => any[]
  prompt: () => PromptRef | undefined
  restorePrompt: ReturnType<typeof usePromptRestore>
  toast: ReturnType<typeof useToast>
  isDisposed: () => boolean
}) {
  const { dialog, storage, data, route, messages, prompt, restorePrompt, toast, isDisposed } = ctx
  const [goUpsell, updateGoUpsell] = storage.store<{ lastSeenAt?: number; dontShow?: boolean }>("go-upsell", {
    initial: {},
  })
  const [goUpsellMemory, updateGoUpsellMemory] = storage.memory<{ lastSeenAt?: number; dontShow?: boolean }>(
    "go-upsell",
    { initial: {} },
  )
  const handledLimits = new Set<string>()
  useUsageAlerts(() => route.sessionID)
  // Restore the prompt when the free allowance, an MaiCode Go limit or Go's standing stops it, and offer MaiCode Go on
  // the first free allowance hit in a day.
  onCleanup(
    data.on("session.step.failed", async (event) => {
      const type = event.data.error.type
      if (event.data.sessionID !== route.sessionID) return
      if (type !== "provider.free-limit" && type !== "provider.go-limit" && type !== "provider.go-access") return
      if (handledLimits.has(event.data.assistantMessageID)) return
      handledLimits.add(event.data.assistantMessageID)
      const empty = (ref: PromptRef | undefined): ref is PromptRef =>
        !!ref &&
        !ref.current.text.trim() &&
        !ref.current.files?.length &&
        !ref.current.agents?.length &&
        !ref.current.skills?.length &&
        !ref.current.pasted.length
      if (!empty(prompt())) return
      const list = messages()
      const end = list.findIndex((item) => item.id === event.data.assistantMessageID)
      let recalled: SessionMessageUser | undefined
      for (let i = end - 1; i >= 0 && !recalled; i--) {
        const item = list[i]
        if (!item || item.type === "shell" || item.type === "idle") break
        if (item.type === "user" && !data.session.input.has(route.sessionID, item.id)) recalled = item
      }
      const restored = recalled
        ? await restorePrompt(recalled).catch((error) => {
            toast.show({ message: errorMessage(error), variant: "error", duration: 5000 })
            return null
          })
        : undefined
      // Media refs load before the prompt comes back; typing or a shell command meanwhile keeps it and skips the offer.
      if (restored === null || isDisposed() || route.sessionID !== event.data.sessionID) return
      const current = prompt()
      if (!empty(current) || current.mode !== "normal") return
      if (restored) current.set(restored)
      if (type !== "provider.free-limit" || dialog.stack.length > 0) return
      if (goUpsell.dontShow || goUpsellMemory.dontShow) return
      const now = Date.now()
      const seen = Math.max(goUpsell.lastSeenAt ?? 0, goUpsellMemory.lastSeenAt ?? 0)
      if (seen > 0 && now - seen < 86_400_000) return
      const expectedText = current.current.text
      const expectedFiles = current.current.files?.length ?? 0
      const expectedAgents = current.current.agents?.length ?? 0
      const expectedSkills = current.current.skills?.length ?? 0
      const expectedPasted = current.current.pasted.length
      const hasRecalledPrompt = () => {
        const active = prompt()
        return Boolean(
          !isDisposed() &&
            route.sessionID === event.data.sessionID &&
            active &&
            active.current.text === expectedText &&
            (active.current.files?.length ?? 0) === expectedFiles &&
            (active.current.agents?.length ?? 0) === expectedAgents &&
            (active.current.skills?.length ?? 0) === expectedSkills &&
            active.current.pasted.length === expectedPasted,
        )
      }
      const canOpen = () =>
        Boolean(hasRecalledPrompt() && dialog.stack.length === 0 && !goUpsell.dontShow && !goUpsellMemory.dontShow)
      const previousSeen = goUpsellMemory.lastSeenAt
      updateGoUpsellMemory((draft) => {
        draft.lastSeenAt = now
      })
      let claimed = false
      void updateGoUpsell((draft) => {
        if (draft.dontShow) {
          updateGoUpsellMemory((mem) => {
            mem.dontShow = true
            mem.lastSeenAt = draft.lastSeenAt ?? previousSeen
          })
          return
        }
        if ((draft.lastSeenAt ?? 0) > 0 && now - (draft.lastSeenAt ?? 0) < 86_400_000) {
          updateGoUpsellMemory((mem) => {
            mem.lastSeenAt = draft.lastSeenAt
          })
          return
        }
        if (!canOpen()) {
          updateGoUpsellMemory((mem) => {
            mem.lastSeenAt = previousSeen
          })
          return
        }
        draft.lastSeenAt = now
        claimed = true
      })
        .catch(() => {
          claimed = true
        })
        .then(() => {
          if (!claimed || !canOpen()) return
          dialog.replace(() => (
            <DialogGoUpsell
              reset={freeLimitReset(event.data.error.retryAfterMs, event.created)}
              canContinue={hasRecalledPrompt}
              onDontShowAgain={() => {
                updateGoUpsellMemory((draft) => {
                  draft.dontShow = true
                })
                void updateGoUpsell((draft) => {
                  draft.dontShow = true
                }).catch(() => undefined)
              }}
              onSubscribe={() => {
                prompt()?.submit()
              }}
            />
          ))
        })
    }),
  )
}
