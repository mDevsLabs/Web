import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Index,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
  type JSX,
} from "solid-js"
import { useData } from "../context"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { linkSegments } from "../components/link-segments"
import {
  sessionReferenceClipboardText,
  sessionReferenceText,
  setupSessionLinks,
} from "../components/markdown-session-links"
import { useMarkdown } from "../context/markdown"
import { ImagePreview } from "@mdevs/mai-ui/image-preview"
import { getFilename } from "@mdevs/mai-util/path"
import { AttachmentCard } from "./attachment-card"
import { UserMessageQuotes } from "./user-message-quotes"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Menu } from "@mdevs/mai-ui/menu"
import { Icon } from "@mdevs/mai-ui/icon"
import { createDisclosure } from "../components/disclosure"
import { springStyle } from "@mdevs/mai-ui/motion/solid"
import { userRunSpring, type UserRun } from "../timeline/user-runs"
import type {
  PromptAgentAttachment,
  PromptAttachment,
  SessionMessageAssistant,
  SessionMessageUser,
} from "@mdevs/mai-client/promise"
import type { SessionUserActions, SessionUserAttachmentReference, SessionUserComment } from "../actions"
import { agentLabel } from "./agent-label"
import { attached, deduplicateAttached, typeLabel } from "../components/message-file"
import { resolveAttachmentMediaTarget } from "./attachment-media-machine"
import { createAttachmentMedia } from "./attachment-media"
import {
  createMessageActionState,
  transitionMessageAction,
  viewMessageActions,
  type MessageAction,
  type MessageActionCapabilities,
  type MessageActionEvent,
} from "./action-machine"
import { writeClipboard } from "../components/copy"
import { Option } from "effect"

import { decodeAttachedSecrets, MetaItem, modelItems, MetaItems, UserMessageTransition } from "./message-content-parts"

export function CurrentUserMessageDisplay(props: {
  sessionID: string
  message: SessionMessageUser
  text: string
  agent: string
  model: SessionMessageAssistant["model"]
  actions?: SessionUserActions
  comments?: SessionUserComment[]
  references?: SessionUserAttachmentReference[]
  voice?: boolean
  run?: UserRun
  /** The newest delivered prompt, whose revert undoes the last turn. */
  latest?: boolean
  /** Whether run changes snap now, while a message arrives, rather than spring. Omitted, folding always snaps. */
  runSnaps?: () => boolean
  /** The pointer is somewhere in this message's run, so its last bubble shows the run's meta line. */
  runHovered?: boolean
  /** An open menu keeps its run's meta line in view while the pointer is on the menu. */
  onMenuOpenChange?: (open: boolean) => void
  /** Folds a long message to its first lines with a Read more toggle. Omitted, the message always shows in full. */
  fold?: boolean
  /** Whether a folded message is open. The timeline owns it so it survives row recycling. */
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
}) {
  const data = useData()
  const dialog = useDialog()
  const i18n = useI18n()

  const fold = createDisclosure({
    open: () => props.expanded,
    onOpenChange: (expanded) => props.onExpandedChange?.(expanded),
  })

  const expanded = fold.open
  const setExpanded = fold.setOpen

  const status = createMemo(() => props.actions?.pending?.status(props.message.id))
  // A prompt still `sending` has no server row yet, so nothing can move, delete, revert or fork it.
  const sending = createMemo(() => status() === "sending")
  const pending = createMemo(() => status() !== undefined && status() !== "queued" && !sending())
  const waiting = createMemo(() => status() === "steering" || status() === "stranded" || sending())
  // SAFETY: opted-in reads leave stored files as `media:` refs, a PromptAttachment variant the generated message type does not list.
  const files = createMemo(() => (props.message.files ?? []) as PromptAttachment[])
  const attachments = createMemo(() => deduplicateAttached(files().filter(attached)))
  const references = createMemo(() => props.references ?? [])
  const inlineFiles = createMemo(() => files().filter((file) => !!file.mention))
  const agents = createMemo(() => props.message.agents ?? [])
  const comments = createMemo(() => props.comments ?? [])
  // Quotes give a message without text a bubble of its own.
  const bubble = createMemo(() => !!props.text || comments().length > 0)
  const copyText = () => (props.voice ? props.text : props.message.text)

  // Always show agent and model metadata in desktop view.

  const agentItems = createMemo<MetaItem[]>(() => {
    const agent = agentLabel(props.agent, data.agents)

    return agent ? [{ label: agent }] : []
  })

  // The menu names the day relatively: Today and Yesterday, then the date this year, then the date with its year.
  // A plain function, not a memo, so each menu open compares against the current day.
  const sent = () => {
    const created = new Date(props.message.time.created)
    const now = new Date()
    const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    const days = Math.round((midnight(now) - midnight(created)) / 86_400_000)
    const time = new Intl.DateTimeFormat(i18n.locale(), { timeStyle: "short" }).format(created)

    if (days === 0 || days === 1) {
      const day = new Intl.RelativeTimeFormat(i18n.locale(), { numeric: "auto" }).format(-days, "day")

      return `${day[0]?.toLocaleUpperCase(i18n.locale())}${day.slice(1)}, ${time}`
    }

    if (created.getFullYear() === now.getFullYear())
      return new Intl.DateTimeFormat(i18n.locale(), {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(created)

    return new Intl.DateTimeFormat(i18n.locale(), { dateStyle: "medium", timeStyle: "short" }).format(created)
  }

  const metaLabels = createMemo(() => [...agentItems(), ...modelItems(data, props.model)])

  // In a run, only the last message keeps the meta line; every bubble offers its actions from its own chevron.
  // Bubble corners tighten where two bubbles meet, as in the iOS app's grouped corners.
  const folded = createMemo(() => !!props.run?.below && bubble())

  const meetsAbove = createMemo(
    () => !!props.run?.above && bubble() && attachments().length === 0 && references().length === 0,
  )

  const runPose = () => ({
    meta: folded() ? 0 : 1,
    top: meetsAbove() ? 1 : 0,
    bottom: folded() ? 1 : 0,
  })

  // The first paint is the resting pose; the spring's first write lands a frame later.
  const restingPose = untrack(runPose)

  let root: HTMLDivElement | undefined
  springStyle(
    () => root,
    runPose,
    (el, value) => {
      el.style.setProperty("--user-run-meta", `${value.meta}`)
      el.style.setProperty("--user-run-top", `${value.top}`)
      el.style.setProperty("--user-run-bottom", `${value.bottom}`)
      el.toggleAttribute("data-run-meta-hidden", value.meta === 0)
    },
    // Folding a meta line away is instant while the next message grows in to take its place; otherwise it springs in step
    // with the line that replaces it.
    { ...userRunSpring, snap: () => folded() && (props.runSnaps?.() ?? true) },
  )

  // Delivery drops the Pending footer at once rather than fading it like the hover reveal.
  createEffect(
    on(
      waiting,
      (now, before) => {
        if (now || !before || !root) return
        const element = root
        element.toggleAttribute("data-delivering", true)
        requestAnimationFrame(() => element.toggleAttribute("data-delivering", false))
      },
      { defer: true },
    ),
  )

  const [action, setAction] = createSignal(createMessageActionState())

  const capabilities = createMemo<MessageActionCapabilities>(() => ({
    pending: pending(),
    canPending: !!props.actions?.pending,
    canRevert: !!props.actions?.revert,
    canFork: !!props.actions?.fork,
  }))

  const actionView = createMemo(() => viewMessageActions(action(), capabilities()))

  const runAction = (kind: MessageAction) => {
    const input = { sessionID: props.sessionID, messageID: props.message.id }

    if (kind === "queue") return props.actions?.pending?.queue(input)

    if (kind === "remove") return props.actions?.pending?.remove(input)

    if (kind === "revert") return props.actions?.revert?.(input)

    return props.actions?.fork?.(input)
  }

  const dispatch = (event: MessageActionEvent) => {
    const next = transitionMessageAction(action(), event)
    setAction(next.state)
    next.effects.forEach((effect) => {
      // The executor turns a synchronous throw into a rejection, so every outcome settles the attempt.
      void new Promise<void>((resolve) => resolve(runAction(effect.action))).then(
        () => dispatch({ type: "succeeded", attempt: effect.attempt }),
        () => dispatch({ type: "failed", attempt: effect.attempt }),
      )
    })
  }

  const request = (kind: MessageAction) => dispatch({ type: "requested", action: kind, capabilities: capabilities() })

  onCleanup(() => dispatch({ type: "disposed" }))

  const renderMenu = () => (
    <Show when={!sending()}>
      <span data-slot="user-message-menu">
        <Menu gutter={4} placement="top-end" onOpenChange={(open) => props.onMenuOpenChange?.(open)}>
          {/* The chevron explains itself, so it carries only an accessible name, no tooltip. */}
          <Menu.Trigger
            as={IconButton}
            icon={<Icon name="chevron-down" />}
            size="small"
            variant="ghost-muted"
            onMouseDown={(event: MouseEvent) => event.preventDefault()}
            onClick={(event: MouseEvent) => event.stopPropagation()}
            aria-label={i18n.t("ui.message.moreActions")}
          />
          <Menu.Portal>
            <Menu.Content>
              <Menu.Group>
                <Menu.GroupLabel>
                  <Show when={!waiting()} fallback={i18n.t("ui.message.pending")}>
                    <time dateTime={new Date(props.message.time.created).toISOString()}>{sent()}</time>
                  </Show>
                </Menu.GroupLabel>
              </Menu.Group>
              <Menu.Separator />
              <Show when={pending() && props.actions?.pending}>
                <Menu.Item disabled={actionView().disabled.queue} onSelect={() => request("queue")}>
                  <Icon name="bullet-list" />
                  {i18n.t("ui.message.moveToQueue")}
                </Menu.Item>
              </Show>
              <Menu.Item disabled={!copyText()} onSelect={() => void writeClipboard(copyText())}>
                <Icon name="copy" />

                {i18n.t("ui.message.copyMessage")}
              </Menu.Item>
              {/* Like the iOS app, a Voice message also offers the full prompt the session received. */}
              <Show when={props.voice}>
                <Menu.Item onSelect={() => void writeClipboard(props.message.text)}>
                  <Icon name="copy" />
                  {i18n.t("ui.message.copyFullMessage")}
                </Menu.Item>
              </Show>
              {/* A pending steer has no history to fork from yet. */}
              <Show when={!pending()}>
                <Menu.Item disabled={actionView().disabled.fork} onSelect={() => request("fork")}>
                  <Icon name="fork" />
                  {i18n.t("ui.message.forkMessage")}
                </Menu.Item>
              </Show>
              {/* A pending steer is withdrawn rather than reverted; a sent message reverts only where the host allows it. */}
              <Show
                when={pending() && props.actions?.pending}
                fallback={
                  <Show when={props.actions?.revert}>
                    <Menu.Separator />
                    <Menu.Item disabled={actionView().disabled.revert} onSelect={() => request("revert")}>
                      <Icon name="reset" />
                      {props.latest ? i18n.t("ui.message.undoMessage") : i18n.t("ui.message.revertMessage")}
                    </Menu.Item>
                  </Show>
                }
              >
                <Menu.Separator />
                <Menu.Item
                  data-variant="critical"
                  disabled={actionView().disabled.remove}
                  onSelect={() => request("remove")}
                >
                  <Icon name="trash" />
                  {i18n.t("ui.message.deletePending")}
                </Menu.Item>
              </Show>
            </Menu.Content>
          </Menu.Portal>
        </Menu>
      </span>
    </Show>
  )

  const secrets = createMemo(() => Option.getOrUndefined(decodeAttachedSecrets(props.message.metadata))?.secrets ?? [])

  const renderAttachments = () => (
    <Show when={attachments().length > 0 || references().length > 0 || secrets().length > 0}>
      <div data-slot="user-message-attachments">
        <For each={secrets()}>
          {(secret) => (
            <AttachmentCard title={secret.name}>
              <Icon name="lock" />
              <span data-slot="attachment-card-label">
                {secret.scope === "project" ? i18n.t("ui.secret.card.project") : i18n.t("ui.secret.card.global")}
              </span>
            </AttachmentCard>
          )}
        </For>
        <For each={references()}>
          {(file) => (
            <AttachmentCard title={file.name} hover={file.path}>
              {typeLabel(file.name, file.mime, i18n.t("ui.common.file"))}
            </AttachmentCard>
          )}
        </For>
        <Index each={attachments()}>
          {(file) => {
            const mediaTarget = createMemo(() =>
              resolveAttachmentMediaTarget(file(), { peekMedia: data.peekMedia, hasReader: !!data.readMedia }),
            )

            const media = createAttachmentMedia(mediaTarget)
            const name = () => file().name ?? i18n.t("ui.message.attachment.alt")
            const image = () => file().mime.startsWith("image/")

            const width = () => {
              const current = file()

              return "width" in current ? current.width : undefined
            }

            const height = () => {
              const current = file()

              return "height" in current ? current.height : undefined
            }

            return (
              <Show
                when={!image()}
                fallback={
                  <div
                    data-slot="user-message-attachment"
                    data-type="image"
                    data-clickable={media.view().clickable ? "true" : undefined}
                    data-placeholder={media.view().placeholder ? "true" : undefined}
                    data-width={width()}
                    data-height={height()}
                    onClick={(event) => {
                      const src = media.view().src
                      const origin = event.currentTarget

                      if (src) return dialog.show(() => <ImagePreview src={src} alt={name()} origin={origin} />)

                      if (media.view().canRetry) media.retry()
                    }}
                  >
                    <Switch>
                      <Match when={media.view().src}>
                        {(src) => (
                          <img
                            data-slot="user-message-attachment-image"
                            src={src()}
                            width={width()}
                            height={height()}
                            alt={name()}
                          />
                        )}
                      </Match>
                      <Match when={media.view().status === "failed"}>
                        <div
                          data-slot="user-message-attachment-icon"
                          role="img"
                          aria-label={i18n.t("ui.fileMedia.state.error", {
                            kind: i18n.t("ui.fileMedia.kind.image"),
                          })}
                        >
                          <Icon name="outline-photo" size="small" />
                        </div>
                      </Match>
                    </Switch>
                  </div>
                }
              >
                <AttachmentCard
                  title={getFilename(name())}
                  hover={name()}
                  clickable={!!props.actions?.openAttachment}
                  onClick={() => props.actions?.openAttachment?.(file())}
                >
                  {typeLabel(name(), file().mime, i18n.t("ui.common.file"))}
                </AttachmentCard>
              </Show>
            )
          }}
        </Index>
      </div>
    </Show>
  )

  // Inline quotes follow the text inside the fold, so Collapse long messages folds the whole bubble.
  const renderBody = () => (
    <>
      <Show when={props.text}>
        <CurrentHighlightedText text={props.text} files={inlineFiles()} agents={agents()} references={references()} />
      </Show>
      <Show when={comments().length > 0}>
        <UserMessageQuotes comments={comments()} />
      </Show>
    </>
  )

  return (
    <div
      ref={root}
      data-component="user-message"
      data-pending={waiting() ? "true" : undefined}
      data-run-folded={folded() ? "" : undefined}
      data-run-above={meetsAbove() ? "" : undefined}
      data-run-hovered={props.runHovered ? "" : undefined}
      data-run-meta-hidden={restingPose.meta === 0 ? "" : undefined}
      style={{
        "--user-run-meta": `${restingPose.meta}`,
        "--user-run-top": `${restingPose.top}`,
        "--user-run-bottom": `${restingPose.bottom}`,
      }}
      data-timeline-part-id={props.text ? `${props.message.id}:text:0` : undefined}
    >
      {renderAttachments()}
      <Show when={bubble()}>
        <div data-slot="user-message-body" data-voice={props.voice ? "true" : undefined}>
          <Show when={props.voice}>
            <div data-slot="user-message-voice" role="img" aria-label={i18n.t("ui.message.voice")}>
              <Tooltip appearance="compact" value={i18n.t("ui.message.voice")} placement="top" gutter={4}>
                <Icon name="outline-wave-audio" size="small" />
              </Tooltip>
            </div>
          </Show>
          <div data-slot="user-message-text" dir="auto" onCopy={copySessionReferences}>
            <Show when={props.fold} fallback={renderBody()}>
              <UserMessageFold
                id={`${props.message.id}-text`}
                text={props.text}
                expanded={expanded()}
                onExpandedChange={setExpanded}
              >
                {renderBody()}
              </UserMessageFold>
            </Show>
            {renderMenu()}
          </div>
        </div>
      </Show>
      {/* Like the TUI, a pending steer of only attachments still offers its actions. */}
      <Show when={bubble() || pending()}>
        <div data-slot="user-message-copy-wrapper">
          <span data-slot="user-message-meta-wrap">
            <span data-slot="user-message-meta">
              <Show when={metaLabels().length > 0}>
                <span data-slot="user-message-meta-label">
                  <MetaItems items={metaLabels()} slot="user-message" />
                </span>
              </Show>
              {/* Pending closes the line and stays in view; the agent and model before it show on hover. */}
              <UserMessageTransition active={waiting()}>
                <Show when={metaLabels().length > 0}>
                  <span data-slot="user-message-pending-separator" aria-hidden="true">
                    {"\u00B7"}
                  </span>
                </Show>
                <span data-slot="user-message-pending">{i18n.t("ui.message.pending")}</span>
              </UserMessageTransition>
            </span>
          </span>
          <Show when={!bubble()}>{renderMenu()}</Show>
        </div>
      </Show>
    </div>
  )
}

// The MaiCode iOS app's fold (UserBubbleFold): a message past 12 lines shows its first 8, so a fold always hides at
// least 5 lines and a message just past the limit never folds away a line or two.
export const USER_MESSAGE_FOLD = { over: 12, show: 8 }

export function UserMessageFold(props: {
  id: string
  text: string
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  children: JSX.Element
}) {
  const i18n = useI18n()
  // Hard line breaks are a floor on the laid-out lines, so most long messages fold before the row is first measured.
  const [lines, setLines] = createSignal(props.text.trimEnd().split("\n").length)
  const long = () => lines() > USER_MESSAGE_FOLD.over
  const folded = () => long() && !props.expanded

  let content: HTMLDivElement | undefined
  let toggle: HTMLButtonElement | undefined

  // The text is laid out whole and clipped, so its own height is the measure at any width.
  const measure = () => {
    // A cached tab's timeline is detached while hidden and measures 0.
    if (!content?.isConnected || content.offsetHeight === 0) return
    const lineHeight = parseFloat(getComputedStyle(content).lineHeight) || 20
    setLines(Math.round(content.offsetHeight / lineHeight))
  }

  onMount(() => {
    // The bubble gets its wrapping width after the surrounding view mounts.
    queueMicrotask(measure)
    const observer = new ResizeObserver(measure)
    observer.observe(content!)
    onCleanup(() => observer.disconnect())
  })

  // Opening grows the row downward, so its top stays put. Closing a message whose top is scrolled above the screen
  // would leave the reader past its end, so then the toggle stays where it was pressed.
  const flip = () => {
    const opening = !props.expanded
    const scroller = toggle ? scrollParent(toggle) : undefined
    const above = !!content && !!scroller && content.getBoundingClientRect().top < viewportTop(scroller)
    const before = toggle?.getBoundingClientRect().top
    props.onExpandedChange(opening)

    if (opening || !above || before === undefined || !toggle || !scroller) return
    const moved = before - toggle.getBoundingClientRect().top

    if (moved > 1) scroller.scrollTop -= moved
  }

  return (
    <>
      <div
        id={props.id}
        data-slot="user-message-fold"
        data-folded={folded() ? "" : undefined}
        style={{ "max-height": folded() ? `${USER_MESSAGE_FOLD.show}lh` : undefined }}
      >
        <div ref={content}>{props.children}</div>
      </div>
      <Show when={long()}>
        <button
          ref={toggle}
          type="button"
          data-slot="user-message-fold-toggle"
          aria-expanded={props.expanded}
          aria-controls={props.id}
          onClick={flip}
        >
          <span>{props.expanded ? i18n.t("ui.message.showLess") : i18n.t("ui.message.readMore")}</span>
          <Icon name="chevron-down" />
        </button>
      </Show>
    </>
  )
}

export function viewportTop(scroller: Element) {
  return scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top
}

export function scrollParent(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY

    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node
  }

  return document.scrollingElement
}

export function CurrentHighlightedText(props: {
  text: string
  files: PromptAttachment[]
  agents: PromptAgentAttachment[]
  references?: SessionUserAttachmentReference[]
}) {
  const segments = createMemo(() => {
    const references = [
      ...props.files.flatMap((file) =>
        file.mention ? [{ start: file.mention.start, end: file.mention.end, type: "file" as const }] : [],
      ),
      ...(props.references ?? []).flatMap((file) =>
        (file.mentions ?? []).map((mention) => ({ start: mention.start, end: mention.end, type: "file" as const })),
      ),
      ...props.agents.flatMap((agent) =>
        agent.mention ? [{ start: agent.mention.start, end: agent.mention.end, type: "agent" as const }] : [],
      ),
    ].sort((a, b) => a.start - b.start)

    const result: HighlightSegment[] = []

    // Plain text between references may contain URLs, which become links.
    const pushText = (text: string) =>
      result.push(
        ...linkSegments(text).map(
          (segment): HighlightSegment => ({
            text: segment.text,
            type: segment.href ? "link" : undefined,
          }),
        ),
      )

    let last = 0
    references.forEach((reference) => {
      if (reference.start < last) return

      if (reference.start > last) pushText(props.text.slice(last, reference.start))
      result.push({ text: props.text.slice(reference.start, reference.end), type: reference.type })
      last = reference.end
    })

    if (last < props.text.length) pushText(props.text.slice(last))

    return result
  })

  return (
    <For each={segments()}>
      {(segment) => (
        <Show
          when={segment.type === "link"}
          fallback={
            <span data-highlight={segment.type}>
              <Show
                when={segment.type && segment.text.startsWith("@")}
                fallback={<SessionReferenceText text={segment.text} />}
              >
                <span data-slot="user-message-mention-prefix">@</span>
                {segment.text.slice(1)}
              </Show>
            </span>
          }
        >
          <a data-slot="user-message-link" href={segment.text} target="_blank" rel="noopener noreferrer">
            {segment.text}
          </a>
        </Show>
      )}
    </For>
  )
}

export type HighlightSegment = { text: string; type?: "file" | "agent" | "link" }

export function copySessionReferences(event: ClipboardEvent & { currentTarget: HTMLDivElement }) {
  const selection = window.getSelection()

  if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed) return
  const ranges = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))

  if (!ranges.every((range) => event.currentTarget.contains(range.commonAncestorContainer))) return
  const text = sessionReferenceClipboardText(event.currentTarget, ranges)

  if (text === undefined) return
  event.preventDefault()
  event.clipboardData.setData("text/plain", text)
}

export function SessionReferenceText(props: { text: string }) {
  const markdown = useMarkdown()
  const root = document.createElement("span")
  createEffect(() => root.replaceChildren(sessionReferenceText(props.text, (id) => markdown?.sessionTitle?.(id))))
  onCleanup(
    setupSessionLinks(
      root,
      () => markdown?.openSession,
      () => markdown?.sessionMenu,
    ),
  )

  return root
}
