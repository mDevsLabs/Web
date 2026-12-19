import { Button } from "@mdevs/mai-ui/button"
import { Icon } from "@mdevs/mai-ui/icon"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { LineCommentEditor } from "@mdevs/mai-ui/line-comment"
import { Keybind } from "@mdevs/mai-ui/keybind"
import { Menu } from "@mdevs/mai-ui/menu"
import { MenuScroll } from "@mdevs/mai-ui/menu-scroll"
import { showToast } from "@mdevs/mai-ui/toast"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { For, Index, Show, untrack, type JSX, type ParentProps } from "solid-js"
import { createKeyed } from "@mdevs/mai-plugin/gui"
import { addressParts } from "./address"
import { AddressField, BrowserNavigation, PageRow } from "./address-field"
import { Glyph } from "./choices"
import { bare } from "./history/page"
import { SignInOffer } from "./import-prompt"
import { FailureBar, FailurePage } from "./failure-view"
import { FindBar } from "./find-bar"
import { RefusalBar } from "./refusal-bar"
import { PromptBar, PromptDialog } from "./prompts"
import { ViewportControls } from "./viewport-controls"
import { viewportToolbarAvailable } from "./viewport-toolbar-machine"
import { ViewportHandles } from "./viewport-handles"

import { type BrowserPaneProps, type BrowserPaneRefs, createBrowserPaneState } from "./panel-state"
import { SiteInformation } from "./panel-site-info"

export type { BrowserPaneProps }

export default function SessionBrowserPane(props: BrowserPaneProps) {
  const refs: BrowserPaneRefs = {}
  const {
    plugin,
    keybinds,
    embeds,
    state,
    address,
    failed,
    loadFailed,
    serverFile,
    offline,
    suspended,
    command,
    setConfirming,
    offering,
    extensions,
    extensionsButton,
    chooseExtension,
    page,
    available,
    addressField,
    setAddressField,
    empty,
    shown,
    embed,
    find,
    pageFailure,
    barFailure,
    prompt,
    promptKey,
    guarded,
    promptFocus,
    answer,
    inspectable,
    windowZoom,
    fixedViewport,
    fit,
    size,
    embedVisible,
    toolbarContext,
    toolbarVisible,
    notice,
    dispatchToolbar,
    toggleToolbar,
    overlayed,
    picking,
    comment,
    note,
    dispatchOverlay,
    recent,
    pageTarget,
    menuPage,
    setMenuPage,
    closeOverlay,
    toggleInspect,
    focusAddress,
    imported,
    importSignIn,
    submitOverlay,
    sendOverlay,
    openNote,
    zoomed,
    resizable,
    dimensions,
    viewportMessage,
    zoomPage,
    copyLink,
    failureActions,
    spotlight,
    trackPage,
    placement,
  } = createBrowserPaneState(props, refs)

  // The outer box anchors the editors while the preview grid scrolls underneath.
  const Preview = (view: ParentProps) => (
    <div class="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={(el) => (refs.preview = el)}
        data-component="browser-preview"
        data-fixed={fixedViewport() ? "" : undefined}
        data-resizable={resizable() ? "" : undefined}
        data-manual={fixedViewport()?.scale ? "" : undefined}
        data-embed-clip={fixedViewport()?.scale ? "" : undefined}
        style={{
          "grid-template-columns": fit() ? `${size().width}px` : "minmax(0, 1fr)",
          "grid-template-rows": fit() ? `${size().height}px` : "minmax(0, 1fr)",
        }}
      >
        {view.children}
        <Show when={resizable()} keyed>
          {(id) => (
            <ViewportHandles
              disabled={overlayed().frozen}
              size={fixedViewport() ?? dimensions()}
              ratio={windowZoom() / (fit()?.scale ?? 1)}
              centered={{ width: size().width <= available().width, height: size().height <= available().height }}
              resize={({ width, height }) => {
                const tab = state()

                if (!tab || embed() !== id) return
                void props.model
                  .setViewport(props.session, tab.id, { mode: "fixed", width, height, scale: fixedViewport()?.scale })
                  .catch(() => {
                    if (embed() === id && !page()?.viewportNotice) showToast({ title: plugin.t("viewport.error") })
                  })
              }}
            />
          )}
        </Show>
      </div>
    </div>
  )

  // A restored tab has no page until the pane first shows it.
  createKeyed(
    () => {
      const tab = state()

      return tab && shown() && !embed() ? tab.id : undefined
    },
    (tabID) => props.model.load(props.session, tabID),
  )

  const tip = (label: string, keys?: readonly string[]): JSX.Element => (
    <div class="flex items-center gap-2">
      <span>{label}</span>
      <Show when={keys && keys.length > 0}>
        <Keybind keys={[...(keys ?? [])]} variant="neutral" />
      </Show>
    </div>
  )

  return (
    <aside
      ref={(el) => (refs.root = el)}
      id="browser-panel"
      // A click on the pane's own surface, like its loading or error view, keeps focus here, so its shortcuts apply.
      tabIndex={-1}
      class="relative size-full min-w-0 overflow-hidden bg-v2-background-bg-base flex flex-col outline-none"
    >
      <div
        data-component="browser-bar"
        class="h-11 shrink-0 flex items-center gap-2 px-3 border-b-[0.5px] border-v2-border-border-muted"
      >
        <BrowserNavigation
          back={!!state()?.canGoBack}
          forward={!!state()?.canGoForward}
          loading={!!state()?.loading}
          reloadable={!!address()}
          go={(direction) => {
            const tab = state()

            if (tab) command({ type: direction, tabID: tab.id })
          }}
          reload={(ignoreCache) => {
            const tab = state()

            if (!tab) return
            command(tab.loading ? { type: "stop", tabID: tab.id } : { type: "reload", tabID: tab.id, ignoreCache })
          }}
        />
        <AddressField
          model={props.model}
          page={() => ({
            tabID: state()?.id,
            url: address(),
            loading: !!state()?.loading,
            generation: state()?.generation ?? 0,
            error: props.model.error(props.session),
          })}
          icon={() => page()?.icon}
          failed={failed}
          disabled={() => !state()}
          navigate={(url, tabID) => {
            if (tabID) command({ type: "navigate", tabID, url })
          }}
          siteless={() => !!page()?.retryOnly}
          // Site information describes one page: another tab or URL closes it, and opening it reads anew.
          site={() => (
            <Show when={`${props.session.key}\n${state()?.id}\n${address()}`} keyed>
              <SiteInformation
                url={address()}
                server={props.session.server.local ? undefined : props.session.server.name}
                site={() => {
                  const tab = state()

                  return tab ? props.model.site(props.session, tab.id) : undefined
                }}
                clear={() => {
                  const tab = state()

                  return tab ? props.model.clearSite(props.session, tab.id) : undefined
                }}
                clearCache={() => {
                  const tab = state()

                  return tab ? props.model.clearCache(props.session, tab.id, address()) : undefined
                }}
              />
            </Show>
          )}
          end={
            // Any zoom but 100% stays in sight, as the system browser shows it; a click resets it.
            <Show when={zoomed()}>
              <Tooltip placement="top" value={plugin.t("zoom.reset")}>
                <button
                  type="button"
                  data-slot="browser-address-zoom"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => zoomPage("reset")}
                >
                  {plugin.t("zoom.percent", { percent: Math.round((page()?.zoom ?? 1) * 100) })}
                </button>
              </Tooltip>
            </Show>
          }
          controls={setAddressField}
        />
        <div class="flex shrink-0 items-center gap-1">
          {/* Extensions load into the profile, where pages of a server on this computer browse. */}
          {/* Keyed by the tab: when an agent's show request changes the tab on screen, an open menu closes rather than
              act on the other tab. */}
          <Show when={props.session.server.local && extensions().length > 0 && props.tab().id} keyed>
            <Menu gutter={4} modal={false} placement="bottom-end">
              <Tooltip placement="top" value={plugin.t("extensions.menu")}>
                <Menu.Trigger
                  as={IconButton}
                  ref={(element: HTMLElement) => {
                    extensionsButton.element = element
                  }}
                  variant="ghost-muted"
                  size="large"
                  data-action="browser-extensions"
                  // A browser extension's own mark, not the one for MaiCode's extensions.
                  icon={<Icon name="puzzle" />}
                  aria-label={plugin.t("extensions.menu")}
                />
              </Tooltip>
              <Menu.Portal>
                <Menu.Content class="w-[220px]" data-browser-popup>
                  <Index each={extensions()}>
                    {(extension) => (
                      <Menu.Item
                        disabled={
                          !extension().enabled ||
                          extension().action?.enabled === false ||
                          !(extension().action ?? extension().popup ?? extension().options)
                        }
                        onSelect={() => chooseExtension(extension())}
                      >
                        <Glyph image={extension().action?.icon ?? extension().icon} fallback="puzzle" class="!size-4" />
                        <span class="min-w-0 flex-1 truncate">{extension().action?.title ?? extension().name}</span>
                        <Show when={extension().action?.badge}>
                          {(badge) => (
                            <span
                              class="shrink-0 rounded-[3px] px-1 text-[10px] font-[530] leading-[14px]"
                              classList={{ "text-v2-text-text-muted": !extension().action?.badgeColor }}
                              style={{
                                "background-color": extension().action?.badgeColor,
                                color: extension().action?.badgeColor
                                  ? (extension().action?.badgeTextColor ?? "#ffffff")
                                  : undefined,
                              }}
                            >
                              {badge()}
                            </span>
                          )}
                        </Show>
                      </Menu.Item>
                    )}
                  </Index>
                  <Menu.Separator />
                  <Menu.Item onSelect={() => plugin.layout.settings("browser")}>
                    {plugin.t("extensions.manage")}
                  </Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu>
          </Show>
          <Tooltip placement="top" value={tip(plugin.t("inspect"), keybinds.keybind("browser.inspect"))}>
            {/* The ghost variant sets the button color, so the active accent needs precedence over it. */}
            <IconButton
              variant="ghost-muted"
              size="large"
              disabled={!inspectable()}
              state={picking() ? "pressed" : undefined}
              classList={{ "!text-v2-icon-icon-accent": overlayed().accent }}
              aria-pressed={picking()}
              aria-label={plugin.t("inspect")}
              onClick={toggleInspect}
              icon={<Icon name="select-element" />}
            />
          </Tooltip>
          {/* Keyed by the tab, as the extensions menu is: an open menu is of the tab it opened on, and closes with it. */}
          <Show when={props.tab().id} keyed>
            <Menu
              gutter={4}
              modal={false}
              placement="bottom-end"
              onOpenChange={(open) => setMenuPage(open ? pageTarget() : undefined)}
            >
              <Tooltip placement="top" value={plugin.t("options")}>
                <Menu.Trigger
                  as={IconButton}
                  ref={(element: HTMLElement) => {
                    refs.options = element
                  }}
                  variant="ghost-muted"
                  size="large"
                  disabled={!state()}
                  icon={<Icon name="outline-dots" />}
                  aria-label={plugin.t("options")}
                />
              </Tooltip>
              <Menu.Portal>
                <Menu.Content class="w-[220px]" data-browser-popup>
                  {/* What most people reach for comes first; the rest is one step away under "More tools". */}
                  <Menu.Item
                    disabled={!inspectable()}
                    onSelect={() => find({ type: "open" })}
                    shortcut={<Keybind keys={[...keybinds.keybind("browser.find")]} variant="neutral" />}
                  >
                    {plugin.t("find.open")}
                  </Menu.Item>
                  {/* One row: out, the zoom itself (which resets it), in. Zooming closes the menu: the page stays a
                      still while the menu covers it, so a zoom would show only once it closed. */}
                  <Menu.ItemRow label={plugin.t("zoom.label")}>
                    <Menu.Item disabled={!address()} aria-label={plugin.t("zoom.out")} onSelect={() => zoomPage("out")}>
                      <Icon name="minus" size="small" />
                    </Menu.Item>
                    <Menu.Item
                      disabled={!zoomed()}
                      aria-label={plugin.t("zoom.reset")}
                      onSelect={() => zoomPage("reset")}
                    >
                      {plugin.t("zoom.percent", { percent: Math.round((page()?.zoom ?? 1) * 100) })}
                    </Menu.Item>
                    <Menu.Item disabled={!address()} aria-label={plugin.t("zoom.in")} onSelect={() => zoomPage("in")}>
                      <Icon name="plus" size="small" />
                    </Menu.Item>
                  </Menu.ItemRow>
                  {/* A disabled item takes no pointer events, so a tooltip never shows: its reason is a line below it. */}
                  <Menu.Group>
                    <Menu.Item disabled={!address() || serverFile()} onSelect={copyLink}>
                      {plugin.t("link.copy")}
                    </Menu.Item>
                    <Show when={menuPage()?.serverFile}>
                      <Menu.GroupLabel class="!h-auto !pb-1.5 !pt-0">
                        <span dir="auto" class="break-words leading-4">
                          {plugin.t("menu.privateAddress")}
                        </span>
                      </Menu.GroupLabel>
                    </Show>
                  </Menu.Group>
                  <Menu.Item disabled={!address() || suspended() || failed()} onSelect={openNote}>
                    {plugin.t("page.add")}
                  </Menu.Item>
                  <Show when={menuPage()?.source}>
                    {(open) => <Menu.Item onSelect={() => open()()}>{plugin.t("preview.source")}</Menu.Item>}
                  </Show>
                  <Menu.Separator />
                  <Menu.Sub gutter={4} overflowPadding={16} overlap>
                    <Menu.SubTrigger>{plugin.t("menu.more")}</Menu.SubTrigger>
                    <Menu.Portal>
                      <Menu.SubContent
                        class="w-max min-w-[220px] max-w-[calc(100vw-32px)]"
                        aria-label={plugin.t("menu.more")}
                        data-browser-popup
                      >
                        <Show when={viewportToolbarAvailable(plugin.app.channel)}>
                          <Menu.Item
                            disabled={!inspectable()}
                            onSelect={toggleToolbar}
                            shortcut={
                              <Keybind keys={[...keybinds.keybind("browser.toggleToolbar")]} variant="neutral" />
                            }
                          >
                            {plugin.t("command.toggleToolbar")}
                          </Menu.Item>
                        </Show>
                        <Menu.Group>
                          <Menu.Item disabled={!menuPage()?.open} onSelect={() => menuPage()?.openPage()}>
                            {plugin.t("menu.openPage")}
                          </Menu.Item>
                          <Show when={!menuPage()?.open}>
                            <Menu.GroupLabel class="!h-auto !pb-1.5 !pt-0">
                              <span dir="auto" class="break-words leading-4">
                                {plugin.t("menu.pageUnavailable")}
                              </span>
                            </Menu.GroupLabel>
                          </Show>
                        </Menu.Group>
                        <Show when={menuPage()?.reveal}>
                          <Menu.Item onSelect={() => menuPage()?.revealFile()}>{plugin.t("external.reveal")}</Menu.Item>
                        </Show>
                        <Menu.Item
                          disabled={!address()}
                          onSelect={() => {
                            const tab = state()

                            if (tab) command({ type: "reload", tabID: tab.id, ignoreCache: true })
                          }}
                          shortcut={<Keybind keys={[...keybinds.keybind("browser.hardReload")]} variant="neutral" />}
                        >
                          {plugin.t("menu.hardReload")}
                        </Menu.Item>
                        <Menu.Item
                          disabled={!props.model.historyClearable()}
                          // The list empties at once; a history main could not clear is said, and the item stays to try again.
                          onSelect={() =>
                            void props.model.clearHistory().then((cleared) => {
                              if (!cleared)
                                plugin.toast.show({ variant: "error", title: plugin.t("history.clear.failed") })
                            })
                          }
                        >
                          {plugin.t("history.clear")}
                        </Menu.Item>
                      </Menu.SubContent>
                    </Menu.Portal>
                  </Menu.Sub>
                  <Menu.Separator />
                  <Menu.Item onSelect={() => plugin.layout.settings("browser")}>{plugin.t("settings.open")}</Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu>
          </Show>
        </div>
      </div>
      {/*
        The bars above the page, always in this order: the sign-in offer, the site's permission request, the tab's
        notice, a command that did not work, then find. A page that did not load is never a bar: the page area says so. A dialog that blocks the page sits over the page area alone, never over a bar; find, which
        would search the page behind it, closes while it shows.
      */}
      {/* Above a page, where a signed-out site is the reason to import; the new tab page shows the offer as a card. */}
      <Show when={offering() && !empty() && !suspended()}>
        <SignInOffer variant="bar" imported={imported} closed={() => setConfirming(false)} />
      </Show>
      <Show when={promptKey(false)} keyed>
        {(key) => (
          <Show when={key ? prompt() : undefined}>
            {(view) => <PromptBar view={view()} answer={answer()} focus={untrack(promptFocus)} held={guarded()} />}
          </Show>
        )}
      </Show>
      <Show when={state()?.id} keyed>
        {(id) => (
          <>
            <Show when={props.model.notice(props.session, id)}>
              {(notice) => (
                <RefusalBar
                  notice={notice()}
                  held={guarded()}
                  answer={async (dismiss, copy) => {
                    const passkey = notice().passkey

                    if (dismiss || !passkey) return props.model.answerNotice(props.session, id, dismiss, copy)

                    if (passkey.newTab !== undefined) {
                      props.model.openURL(props.session, passkey.newTab)

                      return props.model.answerNotice(props.session, id, true)
                    }

                    importSignIn(id, passkey)
                  }}
                />
              )}
            </Show>
            <Show when={barFailure()}>
              {(current) => (
                <FailureBar
                  text={current().text}
                  retry={current().retry}
                  dismiss={() => props.model.dismissFailure(props.session, current().id)}
                />
              )}
            </Show>
            <Show when={!suspended() && !promptKey(true) && props.model.search(props.session, id)}>
              {(view) => (
                <FindBar
                  view={view()}
                  input={(el) => {
                    refs.findInput = el
                  }}
                  run={(action) => find(action, id)}
                />
              )}
            </Show>
          </>
        )}
      </Show>
      <Show when={toolbarVisible()}>
        <section data-component="browser-viewport" aria-label={plugin.t("viewport.label")}>
          <Show when={state()?.id} keyed>
            {(tabID) => (
              <Show when={props.session.key} keyed>
                <ViewportControls
                  viewport={page()?.viewport}
                  autoWidth={dimensions().width}
                  autoHeight={dimensions().height}
                  effectiveScale={fit()?.scale ?? 1}
                  zoomed={zoomed()}
                  apply={(viewport) => props.model.setViewport(props.session, tabID, viewport)}
                />
              </Show>
            )}
          </Show>
          <Show when={viewportMessage()}>
            <div data-slot="browser-viewport-message" role="status">
              {viewportMessage()}
              <Show when={zoomed()}>
                <Button size="small" variant="ghost" onClick={() => zoomPage("reset")}>
                  {plugin.t("zoom.reset")}
                </Button>
              </Show>
              <Show when={notice()}>
                <Button
                  size="small"
                  variant="ghost-muted"
                  onClick={() => dispatchToolbar({ type: "notice.dismissed", context: toolbarContext() })}
                >
                  {plugin.t("common.dismiss")}
                </Button>
              </Show>
            </div>
          </Show>
        </section>
      </Show>
      <Preview>
        <embeds.View
          id={embed()}
          // A page blocked in a JavaScript dialog draws no frame, so Chromium cannot capture a still of it: its dialog
          // sits over the dimmed, empty page area at once. "Leave site?" and a sign-in leave the page drawing.
          visible={embedVisible()}
          frozen={overlayed().frozen || !!promptKey(true)}
          // A navigation, in-page or not, a reload starting or a layout viewport change is another page.
          page={JSON.stringify([
            state()?.id,
            state()?.generation,
            state()?.url,
            !!state()?.loading,
            fixedViewport()?.width,
            fixedViewport()?.height,
            fixedViewport()?.scale,
          ])}
          radius={fixedViewport() ? 0 : 10}
          class="relative min-h-0 min-w-0 overflow-hidden bg-v2-background-bg-base flex items-center justify-center"
        >
          <Show when={promptKey(true)} keyed>
            {(key) => (
              <Show when={key ? prompt() : undefined}>
                {(view) => (
                  <PromptDialog
                    view={view()}
                    answer={answer()}
                    focus={untrack(promptFocus)}
                    leave={focusAddress}
                    held={guarded()}
                  />
                )}
              </Show>
            )}
          </Show>
          <Show when={empty() && !failed() && !suspended() && !pageFailure()}>
            <div dir="auto" data-scrollable class="size-full overflow-y-auto">
              <Show when={offering()}>
                <SignInOffer variant="card" imported={imported} closed={() => setConfirming(false)} />
              </Show>
              <Show
                when={recent().length > 0}
                fallback={
                  <div class="mx-auto flex max-w-[360px] flex-col items-center gap-4 px-6 pt-20 text-center">
                    <Icon name="outline-globe" size="large" class="text-v2-icon-icon-muted" />
                    <div class="flex flex-col gap-2">
                      <div class="text-[13px] font-[530] leading-[var(--line-height-compact)] text-v2-text-text-base">
                        {plugin.t("home.title")}
                      </div>
                      <div class="text-[13px] font-[440] leading-[var(--line-height-compact)] text-v2-text-text-muted">
                        {plugin.t("home.description")}
                      </div>
                    </div>
                  </div>
                }
              >
                {/* The pages the browser showed last; the side panel's new tab view offers the other tabs. One visit is
                    enough to list; the list stops at a handful. */}
                <div class="mx-auto flex w-full max-w-[608px] flex-col gap-4 px-6 pt-12 pb-10">
                  <div class="text-[13px] font-[440] leading-[var(--line-height-compact)] text-v2-text-text-muted">
                    {plugin.t("home.recent")}
                  </div>
                  <div class="flex flex-col gap-2">
                    <For each={recent()}>
                      {(visit) => (
                        <PageRow
                          icon={visit.icon}
                          title={visit.title}
                          detail={bare(visit.url)}
                          onClick={() => addressField()?.go(visit.url)}
                        />
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </Show>
          <Show when={suspended() ? undefined : loadFailed()}>
            {(view) => (
              <FailurePage
                title={plugin.t(view().title)}
                description={plugin.t(view().description)}
                warning={view().kind === "insecure"}
                actions={failureActions()}
                code={view().code}
              />
            )}
          </Show>
          <Show when={failed() ? undefined : pageFailure()}>
            {(current) => (
              <FailurePage
                title={current().text}
                description={plugin.t("failed.command.description")}
                actions={[
                  ...(current().retry ? [{ label: plugin.t("common.retry"), run: () => current().retry?.() }] : []),
                  {
                    label: plugin.t("common.close"),
                    run: () => props.model.dismissFailure(props.session, current().id),
                  },
                ]}
              />
            )}
          </Show>
          <Show when={suspended()}>
            <p class="px-6 text-center text-13-regular text-v2-text-text-subtle" role="status">
              {plugin.t(offline() ? "preview.offline" : "suspended")}
            </p>
          </Show>
          <Show when={spotlight()}>
            {(rect) => (
              <div ref={trackPage} class="pointer-events-none absolute inset-0 overflow-hidden">
                <div
                  data-slot="browser-comment-spotlight"
                  class="absolute rounded-[2px]"
                  style={{
                    left: `${rect().x}px`,
                    top: `${rect().y}px`,
                    width: `${rect().width}px`,
                    height: `${rect().height}px`,
                  }}
                />
              </div>
            )}
          </Show>
        </embeds.View>
        <Show when={comment()}>
          {(current) => (
            <div
              ref={(el) => (refs.backdrop = el)}
              data-component="browser-comment"
              class="absolute start-0 top-0 z-10"
              style={{ width: `${available().width}px`, height: `${available().height}px` }}
              onPointerDown={(event) => {
                // A click beside the editor dismisses it unless it would discard a draft.
                if (event.target === event.currentTarget) dispatchOverlay({ type: "backdrop.pressed" })
              }}
            >
              <Show when={placement()}>
                {(position) => (
                  <div
                    ref={(element) =>
                      createResizeObserver(element, (rect) =>
                        dispatchOverlay({ type: "editor.resized", height: rect.height }),
                      )
                    }
                    data-slot="browser-comment-editor"
                    data-prevent-autofocus
                    class="absolute flex flex-col overflow-hidden rounded-[8px] shadow-[var(--v2-elevation-floating)]"
                    style={{
                      left: `${position().left}px`,
                      top: `${position().top}px`,
                      width: `${position().width}px`,
                      "max-height": `${position().maxHeight}px`,
                    }}
                  >
                    <MenuScroll class="min-h-0">
                      <LineCommentEditor
                        variant="compact"
                        label={plugin.t("comment.label")}
                        placeholder={plugin.t("comment.placeholder")}
                        cancelLabel={plugin.t("comment.cancel")}
                        submitLabel={plugin.t(current().draft.trim() ? "comment.submit" : "comment.attach")}
                        allowEmpty
                        style={{
                          "--line-comment-preview-lines": 2,
                          "--line-comment-max-height": `${position().maxHeight}px`,
                        }}
                        value={current().draft}
                        onInput={(value) => dispatchOverlay({ type: "draft.changed", value })}
                        onCancel={closeOverlay}
                        onSubmit={submitOverlay}
                        alternateSubmit={sendOverlay()}
                        mention={{
                          items: (query) => props.screen.file.search(query, { kind: "any" }),
                        }}
                        selection={
                          <span>
                            <Tooltip
                              placement="top"
                              contentStyle={{ "pointer-events": "none" }}
                              value={
                                <span
                                  dir="ltr"
                                  style={{ "font-family": "var(--font-family-mono)", "unicode-bidi": "isolate" }}
                                >
                                  {current().element.selector || current().element.label}
                                </span>
                              }
                            >
                              <span
                                dir="ltr"
                                style={{
                                  "font-family": "var(--font-family-mono)",
                                  "unicode-bidi": "isolate",
                                  display: "-webkit-box",
                                  "-webkit-box-orient": "vertical",
                                  "-webkit-line-clamp": "var(--line-comment-preview-lines)",
                                  overflow: "hidden",
                                  "overflow-wrap": "anywhere",
                                }}
                              >
                                {current().element.selector || current().element.label}
                              </span>
                            </Tooltip>
                          </span>
                        }
                      />
                    </MenuScroll>
                  </div>
                )}
              </Show>
            </div>
          )}
        </Show>
        <Show when={note()}>
          {(current) => (
            <div
              data-component="browser-comment"
              class="absolute start-0 top-0 z-10"
              style={{ width: `${available().width}px`, height: `${available().height}px` }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) dispatchOverlay({ type: "backdrop.pressed" })
              }}
            >
              {/* Under the page actions at the address field's end, which opened it. */}
              <div
                data-slot="browser-comment-editor"
                data-prevent-autofocus
                class="absolute end-2 top-2 flex flex-col overflow-hidden rounded-[6px] shadow-[var(--v2-elevation-raised)]"
                style={{
                  width: "min(400px, calc(100% - 16px))",
                  "max-height": "calc(100% - 16px)",
                }}
              >
                <MenuScroll class="min-h-0">
                  <LineCommentEditor
                    value={current().draft}
                    onInput={(value) => dispatchOverlay({ type: "draft.changed", value })}
                    onCancel={closeOverlay}
                    onSubmit={submitOverlay}
                    alternateSubmit={sendOverlay()}
                    placeholder={plugin.t("page.placeholder")}
                    mention={{
                      items: (query) => props.screen.file.search(query, { kind: "any" }),
                    }}
                    selection={
                      <span class="flex min-w-0 items-center gap-1" dir="ltr">
                        <Icon name="globe" class="shrink-0" />
                        <span class="min-w-0 truncate leading-[var(--line-height-tight)]">
                          {current().title || addressParts(current().url).host || current().url}
                        </span>
                      </span>
                    }
                  />
                </MenuScroll>
              </div>
            </div>
          )}
        </Show>
      </Preview>
      <p class="sr-only" role="status" aria-live="polite">
        {picking() ? plugin.t("inspect.active") : ""}
      </p>
    </aside>
  )
}
