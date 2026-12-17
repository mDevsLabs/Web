import { Accessibility, Feedback, PointerActivationConstraints } from "@dnd-kit/dom"
import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers"
import { DragDropProvider, PointerSensor } from "@dnd-kit/solid"
import { isSortable, useSortable } from "@dnd-kit/solid/sortable"
import { Key } from "@solid-primitives/keyed"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog, useDialogLayer } from "@mdevs/mai-ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@mdevs/mai-ui/dialog"
import { Loader } from "@mdevs/mai-ui/loader"
import { Icon } from "@mdevs/mai-ui/icon"
import { Menu } from "@mdevs/mai-ui/menu"
import { createEffect, createMemo, onCleanup, Show, type JSX } from "solid-js"
import { arrayMove } from "@/runtime/array-move"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { createSessionExporter } from "@/session/commands/export-session"
import { useSessionTitleRegenerator } from "@/session/commands/regenerate-title"
import { SessionCopyMenu } from "@/session/session-copy-menu"
import { SessionReadMenuItem } from "@/session/session-read-menu-item"
import { useSessionTabAvatarState } from "@/shell/layout/project-avatar-state"
import { tabHref } from "@/shell/tabs/tabs"
import { recentRowUnread, type RecentSession } from "./recent-sessions-model"
import { type RecentGroup, type RecentView, type RecentViewRow } from "./recent-view"
import { RecentViewMenu } from "./recent-view-menu"
import { TabNavItem } from "./tab-nav"
import { syncInactiveSession } from "./tab-strip"

export type RecentSessionsListProps = {
  hints: () => boolean
  firstPageLoading: () => boolean
  pinnedSlotContent?: () => JSX.Element | undefined
  pinned: () => RecentSession[]
  reorderPinned: (nextKeys: string[]) => void
  row: (item: () => RecentSession, index?: () => number) => JSX.Element
  organize?: { viewAll: () => void }
  groups: () => RecentGroup<RecentViewRow & { item: RecentSession }>[]
  arrangement: () => RecentView
  setArrangement: (updater: (current: RecentView) => RecentView) => void
  windowed: () => { hasMore: boolean }
  groupLabel: (group: RecentGroup<RecentViewRow>) => string
  collapsed: (group: RecentGroup<RecentViewRow>) => boolean
  hiddenMark: (group: RecentGroup<RecentViewRow & { item: RecentSession }>) => "attention" | "unread" | undefined
  hoverReveal: () => boolean
  toggleGroup: (key: string) => void
  serversVisibleCount: () => number
  shownRows: (group: RecentGroup<RecentViewRow & { item: RecentSession }>) => RecentSession[]
  loadingMore: () => boolean
  showMore: () => void
  recent: () => RecentSession[]
  empty: () => boolean
  failed: () => boolean
  retryFailed: () => void
}

export function RecentSessionsListView(props: RecentSessionsListProps) {
  const language = useLanguage()
  return (
    <div
      data-slot="sidebar-recent"
      data-shortcut-hints={props.hints() ? "" : undefined}
      class="flex min-h-0 flex-1 flex-col [app-region:no-drag]"
    >
      <div data-scrollable class="no-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-1">
        <Show
          when={!props.firstPageLoading()}
          fallback={
            <div class="flex justify-center p-2">
              <Loader role="img" aria-hidden="false" aria-label={language.t("common.loading")} />
            </div>
          }
        >
          {props.pinnedSlotContent?.()}
          <Show when={!props.pinnedSlotContent && props.pinned().length > 0}>
            <div role="group" aria-labelledby="sidebar-recent-pinned" class="flex shrink-0 flex-col gap-2 pb-2.5">
              <SectionHeader id="sidebar-recent-pinned" label={language.t("sidebar.recent.pinned")} />
              <DragDropProvider
                sensors={[
                  PointerSensor.configure({
                    activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })],
                  }),
                ]}
                modifiers={[RestrictToVerticalAxis]}
                plugins={(defaults) => [
                  ...defaults.filter((plugin) => plugin !== Accessibility),
                  Feedback.configure({ dropAnimation: null }),
                ]}
                onDragEnd={(event) => {
                  const source = event.operation.source

                  if (event.canceled || !isSortable(source) || source.initialIndex === source.index) return

                  const visible = props.pinned().map((item) => item.key)
                  props.reorderPinned(arrayMove(visible, source.initialIndex, source.index))
                }}
              >
                <div
                  data-titlebar-tab-list
                  data-focus-scope
                  data-orientation="vertical"
                  class="flex w-full min-w-0 flex-col"
                >
                  <Key each={props.pinned()} by={(item) => item.key}>
                    {(item, index) => props.row(item, index)}
                  </Key>
                </div>
              </DragDropProvider>
            </div>
          </Show>
          <Show
            when={
              props.organize &&
              (props.groups().some((group) => group.rows.length > 0 || props.arrangement().emptyGroups) ||
                props.windowed().hasMore)
            }
          >
            <div data-slot="sidebar-recent-groups" class="flex shrink-0 flex-col gap-2.5 pb-2.5">
              <Key each={props.groups()} by={(group) => group.key}>
                {(group) => (
                  <div
                    role="group"
                    aria-labelledby={`sidebar-recent-${group().key}`}
                    class="flex shrink-0 flex-col gap-2"
                  >
                    <GroupHeader
                      id={`sidebar-recent-${group().key}`}
                      label={props.groupLabel(group())}
                      count={
                        props.arrangement().metadata && props.arrangement().groupBy !== "none"
                          ? group().rows.length
                          : undefined
                      }
                      collapsible={props.arrangement().groupBy !== "none"}
                      collapsed={props.collapsed(group())}
                      mark={props.hiddenMark(group())}
                      hoverReveal={props.hoverReveal()}
                      onToggle={() => props.toggleGroup(group().key)}
                      menu={
                        <RecentViewMenu
                          view={props.arrangement()}
                          servers={props.serversVisibleCount()}
                          onChange={(next) => props.setArrangement((current) => ({ ...current, ...next }))}
                          onViewAll={() => props.organize?.viewAll()}
                        />
                      }
                    />
                    <Show when={props.shownRows(group()).length > 0}>
                      <div
                        data-titlebar-tab-list
                        data-focus-scope
                        data-orientation="vertical"
                        class="flex w-full min-w-0 flex-col"
                      >
                        <Key each={props.shownRows(group())} by={(item) => item.key}>
                          {(item) => props.row(item)}
                        </Key>
                      </div>
                    </Show>
                  </div>
                )}
              </Key>
              <Show when={props.windowed().hasMore && !props.loadingMore()}>
                <Button
                  variant="ghost-muted"
                  size="normal"
                  class="w-full justify-start px-2 focus-visible:-outline-offset-2"
                  onClick={props.showMore}
                >
                  {language.t("sidebar.inbox.showMore")}
                </Button>
              </Show>
            </div>
          </Show>
          <Show when={!props.organize && (props.recent().length > 0 || props.windowed().hasMore)}>
            <div role="group" aria-labelledby="sidebar-recent-list" class="flex shrink-0 flex-col gap-2 pb-2.5">
              <SectionHeader id="sidebar-recent-list" label={language.t("sidebar.recent.section.recent")} />
              <div
                data-titlebar-tab-list
                data-focus-scope
                data-orientation="vertical"
                class="flex w-full min-w-0 flex-col"
              >
                <Key each={props.recent()} by={(item) => item.key}>
                  {(item) => props.row(item)}
                </Key>
              </div>
              <Show when={props.windowed().hasMore && !props.loadingMore()}>
                <Button
                  variant="ghost-muted"
                  size="normal"
                  class="w-full justify-start px-2 focus-visible:-outline-offset-2"
                  onClick={props.showMore}
                >
                  {language.t("sidebar.inbox.showMore")}
                </Button>
              </Show>
            </div>
          </Show>
          <Show when={props.empty()}>
            <div class="px-1.5 py-2 text-[13px] leading-4 text-v2-text-text-faint">
              {language.t("sidebar.recent.empty")}
            </div>
          </Show>
        </Show>
        <Show when={props.loadingMore()}>
          <div class="flex justify-center p-2">
            <Loader role="img" aria-hidden="false" aria-label={language.t("common.loading")} />
          </div>
        </Show>
        <Show when={props.failed() && !props.loadingMore()}>
          <div class="flex justify-center p-2">
            <Button variant="ghost-muted" size="small" onClick={props.retryFailed}>
              {language.t("common.retry")}
            </Button>
          </div>
        </Show>
      </div>
    </div>
  )
}

/** A Recent heading. Grouped headings collapse their group; the Group and sort menu shows on hover. */
export function GroupHeader(props: {
  id: string
  label: string
  count: number | undefined
  collapsible: boolean
  collapsed: boolean
  mark: "attention" | "unread" | undefined
  /** Shows the chevron only on hover or focus (Consolidated). */
  hoverReveal: boolean
  onToggle: () => void
  menu: JSX.Element
}) {
  return (
    <div class="group/header relative flex h-6 shrink-0 items-center">
      <Show
        when={props.collapsible}
        fallback={
          <div
            id={props.id}
            class="flex h-6 min-w-0 flex-1 items-center px-2 text-[13px] leading-4 font-medium text-v2-text-text-muted"
          >
            <span class="min-w-0 truncate">{props.label}</span>
          </div>
        }
      >
        <button
          type="button"
          id={props.id}
          aria-expanded={!props.collapsed}
          class="group/toggle flex h-6 min-w-0 flex-1 items-center gap-1 rounded-[6px] ps-2 pe-8 text-start text-[13px] leading-4 font-medium text-v2-text-text-muted hover:text-v2-text-text-base focus-visible:-outline-offset-2"
          onClick={props.onToggle}
        >
          <span class="min-w-0 truncate">{props.label}</span>
          <Show when={props.count !== undefined}>
            <span class="shrink-0 font-normal text-v2-text-text-faint tabular-nums">{props.count}</span>
          </Show>
          <Show when={props.mark}>
            {(value) => (
              <span
                aria-hidden="true"
                class="size-1.5 shrink-0 rounded-full"
                classList={{
                  "bg-v2-background-bg-accent": value() === "unread",
                  "bg-v2-state-fg-warning": value() === "attention",
                }}
              />
            )}
          </Show>
          <Icon
            name="fill-triangle-down"
            class="shrink-0 text-v2-icon-icon-muted transition-[transform,opacity] motion-reduce:transition-none"
            classList={{
              "-rotate-90 rtl:rotate-90": props.collapsed,
              "opacity-0 group-hover/header:opacity-100 group-focus-visible/toggle:opacity-100 [@media(hover:none)]:opacity-100":
                props.hoverReveal,
            }}
          />
        </button>
      </Show>
      <div class="absolute inset-y-0 end-1 my-auto flex h-5 items-center opacity-0 group-hover/header:opacity-100 focus-within:opacity-100 [&:has([data-expanded])]:opacity-100">
        {props.menu}
      </div>
    </div>
  )
}

export function SectionHeader(props: { id: string; label: string }) {
  return (
    <div
      id={props.id}
      class="flex h-6 shrink-0 items-center gap-1.5 px-2 text-[13px] leading-4 font-medium text-v2-text-text-muted"
    >
      <span class="min-w-0 truncate">{props.label}</span>
    </div>
  )
}

export type RecentSessionTabProps = {
  item: () => RecentSession
  selected: () => boolean
  shortcut: () => number | undefined
  ref: (element: HTMLDivElement) => void
  onUnreadChange: (unread: boolean) => void
  meta: () => string | undefined
  hideAvatar: () => boolean
  pinned: boolean
  canMoveUp: () => boolean
  canMoveDown: () => boolean
  onOpen: () => void
  onPin: () => void
  onUnpin: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  onArchive: () => void
  onDelete: () => void
}

export function RecentSessionSlot(
  props: RecentSessionTabProps & { slotRef?: (element: HTMLDivElement) => void; dragging?: boolean },
) {
  return (
    <div
      ref={props.slotRef}
      data-titlebar-tab-slot
      data-orientation="vertical"
      data-active={props.selected()}
      class="relative flex w-full shrink-0"
    >
      <RecentSessionTab {...props} />
    </div>
  )
}

export function PinnedSessionRow(props: RecentSessionTabProps & { index: () => number }) {
  const sortable = useSortable({
    get id() {
      return props.item().key
    },
    get index() {
      return props.index()
    },
  })

  return <RecentSessionSlot {...props} slotRef={sortable.ref} dragging={sortable.isDragSource()} />
}

// Renders the session as the side tabs do, from the same status, with the Recent menu and no close actions.
export function RecentSessionTab(props: RecentSessionTabProps & { dragging?: boolean }) {
  const global = useGlobal()
  const language = useLanguage()
  const titleRegenerator = useSessionTitleRegenerator()

  const item = () => props.item()
  const server = () => ServerConnection.Key.make(item().server)

  const status = useSessionTabAvatarState(
    server,
    () => item().session.id,
    () => true,
    () => item().session,
  )

  // A busy session shows its progress indicator instead of the unread dot.
  const muted = () => global.sessionPreferences.muted(server(), item().session.id)
  const unread = createMemo(() => recentRowUnread(status.unread(), status.loading(), muted()))

  createEffect(() => props.onUnreadChange(unread()))

  // A permission or form asked before this window connected only shows once loaded, as for an unselected side tab.
  // Only running rows load it: an idle session cannot wait on either, and Recent lists far more sessions than tabs.
  createEffect(() => {
    const ctx = global.serverCtx(server())
    const id = item().session.id

    if (!ctx || props.selected() || !status.loading() || ctx.sdk.connection.status() !== "connected") return

    const timer = window.setTimeout(() => syncInactiveSession(ctx, id), 300)

    onCleanup(() => window.clearTimeout(timer))
  })

  const exporter = createSessionExporter()

  const exportTarget = () => ({ server: server(), sessionID: item().session.id })

  const menu = (rename: () => void) => (
    <>
      <Menu.Item
        disabled={titleRegenerator.regenerating({ server: server(), sessionID: item().session.id })}
        onSelect={rename}
      >
        {language.t("common.rename")}
      </Menu.Item>
      <Menu.Item
        disabled={
          !!item().session.parentID || titleRegenerator.regenerating({ server: server(), sessionID: item().session.id })
        }
        onSelect={() =>
          titleRegenerator.regenerate({
            server: server(),
            sessionID: item().session.id,
            previousTitle: item().session.title,
          })
        }
      >
        {language.t("common.regenerateTitle")}
      </Menu.Item>
      <Show
        when={props.pinned}
        fallback={<Menu.Item onSelect={props.onPin}>{language.t("sidebar.recent.pin")}</Menu.Item>}
      >
        <Menu.Item onSelect={props.onUnpin}>{language.t("sidebar.recent.unpin")}</Menu.Item>
      </Show>
      <SessionReadMenuItem server={server()} session={item().session} />
      <Menu.Item onSelect={() => global.sessionPreferences.update("muted", server(), item().session.id, !muted())}>
        {language.t(muted() ? "sidebar.recent.unmute" : "sidebar.recent.mute")}
      </Menu.Item>
      <Menu.Item onSelect={() => global.sessionPreferences.update("hidden", server(), item().session.id, true)}>
        {language.t("sidebar.recent.hide")}
      </Menu.Item>
      <Show when={props.pinned}>
        <Menu.Separator />
        <Menu.Item disabled={!props.canMoveUp()} onSelect={props.onMoveUp}>
          {language.t("sidebar.recent.moveUp")}
        </Menu.Item>
        <Menu.Item disabled={!props.canMoveDown()} onSelect={props.onMoveDown}>
          {language.t("sidebar.recent.moveDown")}
        </Menu.Item>
      </Show>
      <Menu.Separator />
      <SessionCopyMenu server={server()} session={item().session} />
      <Menu.Item disabled={exporter.exporting(exportTarget())} onSelect={() => exporter.export(exportTarget())}>
        {language.t("common.export")}…
      </Menu.Item>
      <Menu.Separator />
      <Menu.Item onSelect={props.onArchive}>{language.t("common.archive")}</Menu.Item>
      <Menu.Item onSelect={props.onDelete}>{language.t("common.delete")}…</Menu.Item>
    </>
  )

  return (
    <TabNavItem
      ref={props.ref}
      href={tabHref({ type: "session", server: server(), sessionId: item().session.id })}
      server={server()}
      session={item().session}
      preparing={false}
      label={muted() ? language.t("sidebar.recent.muted") : props.meta()}
      hideAvatar={props.hideAvatar()}
      unread={unread()}
      attention={status.attention()}
      loading={status.loading()}
      shortcut={props.shortcut()}
      onNavigate={props.onOpen}
      active={props.selected()}
      dragging={!!props.dragging}
      orientation="vertical"
      menu={menu}
    />
  )
}

export function DeleteSessionDialog(props: { title: string | undefined; onConfirm: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()
  const layer = useDialogLayer()

  const close = () => dialog.close(layer?.id)

  const confirm = () => {
    if (dialog.closing) return
    close()
    props.onConfirm()
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("session.delete.title")}
          description={language.t("session.delete.confirm", {
            name: props.title ?? language.t("command.session.new"),
          })}
        />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={close}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={dialog.closing} onClick={confirm}>
          {language.t("session.delete.button")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
