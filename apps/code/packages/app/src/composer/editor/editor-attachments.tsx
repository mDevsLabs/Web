import { createEffect, createMemo, createResource, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { FileIcon } from "@mdevs/mai-ui/file-icon"
import { Icon } from "@mdevs/mai-ui/icon"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { Menu } from "@mdevs/mai-ui/menu"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { AttachmentCard } from "@mdevs/mai-session-ui/attachment-card"
import { ProgressCircle } from "@mdevs/mai-ui/progress-circle"
import type { Upload } from "../attachments/uploads"
import { CommentCard, commentCardTarget, quoteTooltip } from "@mdevs/mai-session-ui/comment-card"
import { typeLabel } from "@mdevs/mai-session-ui/message-file"
import { getFilename } from "@mdevs/mai-util/path"
import type { ComposerAttachment, ComposerComment } from "../types"
import type { ComposerEditorModel } from "./interaction"
import { QuoteCommentEditor } from "./quote-comment"
import { selectQuoteCommentView, type QuoteCommentController } from "../quote-comment-machine"
import "../attachments/attachments.css"
import "./editor.css"
import "@/shell/palette-menu.css"

import { pointerFocusReturn, type ComposerSecretItem } from "./editor-controls"

export function ComposerAttachments(props: {
  attachments: ComposerAttachment[]
  uploads?: Upload[]
  comments?: ComposerComment[]
  // Files attached without a mention, such as one restored from a prompt another client sent.
  files?: Extract<ComposerComment, { type: "file" }>[]
  activeAttachmentID?: string
  secrets?: readonly ComposerSecretItem[]
  activeCommentID?: string
  removeLabel: string
  onAttachmentClick?: (attachment: ComposerAttachment, origin: HTMLElement) => void
  onAttachmentMention?: (attachment: ComposerAttachment) => void
  preview: (attachment: ComposerAttachment) => Promise<string | undefined>
  onAttachmentRemove: (attachment: ComposerAttachment) => void
  onUploadCancel?: (upload: Upload) => void
  onCommentClick?: (comment: ComposerComment) => void
  onCommentRemove?: (comment: ComposerComment) => void
  onFileRemove?: (file: Extract<ComposerComment, { type: "file" }>) => void
  onSecretClick?: (secret: ComposerSecretItem) => void
  onSecretRemove?: (name: string) => void
  quoteComment: QuoteCommentController
  onQuoteFocus?: () => void
  onQuoteComment?: (quote: Extract<ComposerComment, { type: "quote" }>, comment: string) => void
  quoteSubmit?: ComposerEditorModel["view"]["submit"]["quote"]
  searchPaths?: (query: string) => Promise<string[]>
}) {
  const i18n = useI18n()
  const percent = (upload: Upload) => (upload.size === 0 ? 100 : Math.floor((upload.loaded / upload.size) * 100))
  // A quote added with its editor open renders its chip in the same update, so the anchors are reactive.
  const [anchors, setAnchors] = createStore<Record<string, HTMLElement | undefined>>({})

  // Plain functions, not inline conditionals: the tooltip reads these from event handlers, outside any owner.
  const quoteTitle = (comment: ComposerComment) => (comment.type === "quote" ? quoteTooltip(comment) : undefined)
  const quoteHint = (comment: ComposerComment) => comment.type === "quote" && props.quoteComment.key() !== comment.key

  const commentActive = (comment: ComposerComment) =>
    comment.key === props.activeCommentID || comment.key === props.quoteComment.key()

  const editing = createMemo(() =>
    props.comments?.find(
      (comment): comment is Extract<ComposerComment, { type: "quote" }> =>
        comment.type === "quote" && comment.key === props.quoteComment.key(),
    ),
  )

  return (
    <Show
      when={
        props.attachments.length > 0 ||
        (props.uploads?.length ?? 0) > 0 ||
        (props.comments?.length ?? 0) > 0 ||
        (props.files?.length ?? 0) > 0 ||
        (props.secrets?.length ?? 0) > 0
      }
    >
      <div data-component="composer-attachments" data-slot="composer-attachments" data-focus-scope class="relative">
        <div
          data-slot="composer-attachments-scroll"
          class="flex flex-nowrap gap-2 overflow-x-auto no-scrollbar px-2 pt-2 pb-1"
        >
          <For each={props.comments ?? []}>
            {(comment) => (
              <div
                ref={(element) => {
                  setAnchors(comment.key, element)
                  onCleanup(() => setAnchors(comment.key, undefined))
                }}
                class="relative group shrink-0"
              >
                <Tooltip
                  value={comment.comment}
                  placement="top"
                  openDelay={800}
                  disabled={comment.type === "quote" || comment.type === "note"}
                  contentClass="max-w-[300px] break-words"
                >
                  <CommentCard
                    comment={comment.comment ?? ""}
                    target={commentCardTarget(comment)}
                    title={quoteTitle(comment)}
                    tooltip={quoteHint(comment) || comment.type === "note"}
                    active={commentActive(comment)}
                    onClick={() => {
                      if (comment.type !== "quote") return props.onCommentClick?.(comment)
                      props.quoteComment.set(props.quoteComment.key() === comment.key ? undefined : comment.key)
                    }}
                  />
                </Tooltip>
                <button
                  type="button"
                  onClick={() => props.onCommentRemove?.(comment)}
                  class="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100"
                  aria-label={props.removeLabel}
                >
                  <Icon name="close" class="text-v2-icon-icon-contrast" />
                </button>
              </div>
            )}
          </For>
          <For each={props.secrets ?? []}>
            {(secret) => (
              <div class="relative group shrink-0" data-slot="composer-secret-card">
                <Tooltip value={i18n.t("ui.secret.card.tooltip")} placement="top">
                  <AttachmentCard
                    title={secret.name}
                    surface="base"
                    clickable
                    onClick={() => props.onSecretClick?.(secret)}
                  >
                    <Icon name="lock" />
                    <span data-slot="attachment-card-label">
                      {secret.scope === "project" ? i18n.t("ui.secret.card.project") : i18n.t("ui.secret.card.global")}
                    </span>
                  </AttachmentCard>
                </Tooltip>
                <button
                  type="button"
                  onClick={() => props.onSecretRemove?.(secret.name)}
                  class="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100"
                  aria-label={props.removeLabel}
                >
                  <Icon name="close" class="text-v2-icon-icon-contrast" />
                </button>
              </div>
            )}
          </For>
          <For each={props.files ?? []}>
            {(file) => (
              <div class="relative group shrink-0" data-slot="composer-context-file">
                <Tooltip value={file.path} placement="top" contentClass="break-all">
                  <AttachmentCard title={file.name ?? getFilename(file.path)} surface="base">
                    <FileIcon node={{ path: file.path, type: "file" }} />
                    <span>
                      {typeLabel(file.name ?? file.path, "text/plain", i18n.t("ui.common.file"))}
                      <Show when={file.selection}>
                        {(selection) =>
                          selection().startLine === selection().endLine
                            ? `:${selection().startLine}`
                            : `:${selection().startLine}-${selection().endLine}`
                        }
                      </Show>
                    </span>
                  </AttachmentCard>
                </Tooltip>
                <button
                  type="button"
                  onClick={() => props.onFileRemove?.(file)}
                  class="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100"
                  aria-label={props.removeLabel}
                >
                  <Icon name="close" class="text-v2-icon-icon-contrast" />
                </button>
              </div>
            )}
          </For>
          <For each={props.attachments}>
            {(attachment) => {
              const image = attachment.mime.startsWith("image/")
              // Restored drafts and history carry image ids only, and path attachments carry no bytes; both load when shown.
              const [url] = createResource(() => image && attachment, props.preview)
              // Read state rather than the resource so loading never suspends; the route boundary would detach the screen and drop editor focus.
              const src = () => (url.state === "ready" ? url() : undefined)
              const missing = () => url.state === "errored" || (url.state === "ready" && !url())
              const active = () => props.activeAttachmentID === attachment.id
              const dimmed = () => !!props.activeAttachmentID && props.activeAttachmentID !== attachment.id
              let tile: HTMLDivElement | undefined

              createEffect(() => {
                if (active()) tile?.scrollIntoView({ block: "nearest", inline: "nearest" })
              })

              return (
                <div
                  ref={tile}
                  data-slot="composer-attachment"
                  data-active={active() ? "true" : undefined}
                  class="relative group shrink-0 self-start rounded-[6px] transition-[opacity,box-shadow] duration-150"
                  classList={{
                    "shadow-[0_0_0_2px_var(--v2-border-border-focus)]": active(),
                    "opacity-55": dimmed(),
                  }}
                >
                  <Tooltip
                    value={attachment.type === "path" ? attachment.path : attachment.filename}
                    placement="top"
                    contentClass="break-all"
                  >
                    <Show
                      when={image && !missing()}
                      fallback={
                        <div
                          onMouseDown={(event) => {
                            if (event.altKey) event.preventDefault()
                          }}
                          onClick={(event) => {
                            if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
                            event.preventDefault()
                            props.onAttachmentMention?.(attachment)
                          }}
                        >
                          <AttachmentCard title={attachment.filename} active={active()}>
                            {typeLabel(attachment.filename, attachment.mime, i18n.t("ui.common.file"))}
                          </AttachmentCard>
                        </div>
                      }
                    >
                      <Show when={src()} fallback={<div class="w-[78px] h-[52px]" />}>
                        {(value) => (
                          <img
                            src={value()}
                            alt={attachment.filename}
                            class="w-[78px] h-[52px] rounded-[6px] object-cover"
                            onMouseDown={(event) => {
                              if (event.altKey) event.preventDefault()
                            }}
                            onClick={(event) => {
                              if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
                                event.preventDefault()
                                props.onAttachmentMention?.(attachment)

                                return
                              }

                              props.onAttachmentClick?.(attachment, event.currentTarget)
                            }}
                          />
                        )}
                      </Show>
                      <div
                        class="absolute inset-0 rounded-[6px] pointer-events-none"
                        classList={{
                          "shadow-[inset_0_0_0_0.5px_var(--v2-border-border-base)]": !active(),
                        }}
                      />
                    </Show>
                  </Tooltip>
                  <button
                    type="button"
                    onClick={() => props.onAttachmentRemove(attachment)}
                    class="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100"
                    aria-label={props.removeLabel}
                  >
                    <Icon name="close" class="text-v2-icon-icon-contrast" />
                  </button>
                </div>
              )
            }}
          </For>
          <For each={props.uploads ?? []}>
            {(upload) => (
              <div class="relative group shrink-0" data-slot="composer-upload">
                <Tooltip value={upload.filename} placement="top" contentClass="break-all">
                  <AttachmentCard title={upload.filename}>
                    <span class="inline-flex items-center gap-1">
                      <ProgressCircle percentage={percent(upload)} />
                      {i18n.t("ui.promptInput.uploading", { percent: percent(upload) })}
                    </span>
                  </AttachmentCard>
                </Tooltip>
                <button
                  type="button"
                  onClick={() => props.onUploadCancel?.(upload)}
                  class="absolute -top-1 -end-1 size-4 rounded-full bg-v2-icon-icon-muted outline-solid outline-1 outline-v2-icon-icon-contrast flex items-center justify-center hover-reveal group-hover:opacity-100"
                  aria-label={i18n.t("ui.promptInput.cancelUpload")}
                >
                  <Icon name="close" class="text-v2-icon-icon-contrast" />
                </button>
              </div>
            )}
          </For>
        </div>
        <div
          data-slot="composer-attachments-fade-left"
          class="pointer-events-none absolute inset-y-0 start-0 z-10 w-6 bg-[linear-gradient(to_right,var(--v2-background-bg-base),transparent)] rtl:bg-[linear-gradient(to_left,var(--v2-background-bg-base),transparent)]"
        />
        <div
          data-slot="composer-attachments-fade-right"
          class="pointer-events-none absolute inset-y-0 end-0 z-10 w-6 bg-[linear-gradient(to_left,var(--v2-background-bg-base),transparent)] rtl:bg-[linear-gradient(to_right,var(--v2-background-bg-base),transparent)]"
        />
        <Show when={editing()} keyed>
          {(current) => (
            <Show when={anchors[current.key]}>
              {(anchor) => (
                <QuoteCommentEditor
                  anchor={anchor()}
                  source={props.quoteComment.anchor()}
                  text={current.text}
                  comment={current.comment ?? ""}
                  view={selectQuoteCommentView(props.quoteComment.state(), current.key, current.comment ?? "")}
                  mention={(query) => props.searchPaths?.(query) ?? Promise.resolve([])}
                  onInput={props.quoteComment.setDraft}
                  send={
                    props.quoteSubmit && {
                      available: props.quoteSubmit.available(),
                      delivery: props.quoteSubmit.delivery(),
                      onSubmit: (comment) => props.quoteComment.send(comment, props.quoteSubmit!.onSubmit),
                    }
                  }
                  onSubmit={(comment) => {
                    props.onQuoteComment?.(current, comment)
                    props.quoteComment.set()
                    props.onQuoteFocus?.()
                  }}
                  onClose={(focus) => {
                    props.quoteComment.set()

                    if (focus) props.onQuoteFocus?.()
                  }}
                />
              )}
            </Show>
          )}
        </Show>
      </div>
    </Show>
  )
}

export function ComposerEditorAddMenu(props: {
  disabled?: boolean
  title: string
  keybind?: string[]
  attachLabel: string
  attachShortcut?: string
  secretLabel?: string
  commandsLabel: string
  contextLabel: string
  shellLabel: string
  showShell?: boolean
  onAttach: () => void
  onAddSecret?: () => void
  onCommands: () => void
  onContext: () => void
  onShell: () => void
}) {
  const focus = pointerFocusReturn()

  return (
    <Tooltip
      placement="top"
      value={
        <>
          {props.title}
          <Keybind keys={props.keybind ?? []} variant="neutral" />
        </>
      }
    >
      <Menu gutter={6} modal={false} placement="top-start">
        <Menu.Trigger
          {...focus.trigger}
          as={IconButton}
          data-action="composer-attach"
          type="button"
          icon={<Icon name="plus" />}
          variant="ghost-muted"
          size="large"
          disabled={props.disabled}
          aria-label={props.title}
        />
        <Menu.Portal>
          <Menu.Content
            onCloseAutoFocus={focus.onCloseAutoFocus}
            class="[&_[data-slot=menu-v2-item-shortcut]]:w-5 [&_[data-slot=menu-v2-item-shortcut]]:justify-center"
            style={{ "min-width": "180px" }}
          >
            <Menu.Item onSelect={props.onAttach} shortcut={props.attachShortcut}>
              {props.attachLabel}
            </Menu.Item>
            <Show when={props.onAddSecret}>
              <Menu.Item onSelect={() => props.onAddSecret?.()}>{props.secretLabel}</Menu.Item>
            </Show>
            <Menu.Separator />
            <Menu.Item onSelect={props.onCommands} shortcut="/">
              {props.commandsLabel}
            </Menu.Item>
            <Menu.Item onSelect={props.onContext} shortcut="@">
              {props.contextLabel}
            </Menu.Item>
            <Show when={props.showShell !== false}>
              <Menu.Item onSelect={props.onShell} shortcut="!">
                {props.shellLabel}
              </Menu.Item>
            </Show>
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    </Tooltip>
  )
}

/**
 * A menu returns focus to its trigger when it closes. Closing with Escape counts as keyboard use, so Chromium would
 * ring a trigger the pointer opened; restore focus without the ring and keep it for keyboard opens.
 */
