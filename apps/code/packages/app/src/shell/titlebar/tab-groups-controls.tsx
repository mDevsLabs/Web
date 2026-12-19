import { createMemo, For, Show, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@mdevs/mai-ui/icon"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Menu } from "@mdevs/mai-ui/menu"
import { TextInput } from "@mdevs/mai-ui/text-input"
import { useLanguage } from "@/runtime/i18n/language"
import { type Tab } from "@/shell/tabs/tabs"
import { AUTO_TAB_GROUP_COLORS, TAB_GROUP_MODES, type ComputedTabGroup } from "./tab-groups"
import type { TabStripSection } from "./tab-strip"
import "./tab-groups.css"

import { useTabGroups } from "./tab-groups-ui"

export function createVerticalTabGroupSections() {
  const tabGroups = useTabGroups()

  return createMemo(() =>
    tabGroups.plans()?.map(
      (plan): TabStripSection => ({
        key: plan.key,
        tabs: plan.tabs,
        header: plan.ungrouped ? undefined : <TabGroupHeaderLookup groupKey={plan.key} />,
        groupMeta: {
          color: plan.color,
          collapsed: plan.collapsed,
          ungrouped: plan.ungrouped,
        },
      }),
    ),
  )
}

export function GroupEditorMenuItems(props: { group: ComputedTabGroup }) {
  const tabGroups = useTabGroups()
  const language = useLanguage()

  return (
    <>
      <div class="p-1.5" onKeyDown={(event) => event.stopPropagation()}>
        <TextInput
          appearance="base"
          surface="layer-1"
          class="!w-full min-w-0"
          dir="auto"
          value={props.group.name}
          placeholder={props.group.defaultName || language.t("tabs.groups.name.placeholder")}
          aria-label={language.t("tabs.groups.name.placeholder")}
          onFocusIn={(event) => event.stopPropagation()}
          onInput={(event) => tabGroups.renameGroup(props.group, event.currentTarget.value)}
        />
        <div
          class="mt-2 flex items-center justify-between gap-1 px-0.5"
          role="radiogroup"
          aria-label={language.t("tabs.groups.color")}
        >
          <For each={AUTO_TAB_GROUP_COLORS}>
            {(color) => {
              const selected = () => props.group.color === color

              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected()}
                  aria-label={language.t(`tabs.groups.color.${color}`)}
                  title={language.t(`tabs.groups.color.${color}`)}
                  data-group-color={color}
                  class="flex size-5 items-center justify-center rounded-full transition-transform hover:scale-110"
                  classList={{
                    "ring-2 ring-v2-text-text-base ring-offset-1 ring-offset-v2-background-bg-base": selected(),
                  }}
                  onClick={() => tabGroups.recolorGroup(props.group, color)}
                >
                  <span data-group-swatch class="block size-3.5 rounded-full" />
                </button>
              )
            }}
          </For>
        </div>
      </div>
      <Show when={props.group.kind === "manual" || props.group.allTabs.length > 0}>
        <Menu.Separator />
      </Show>
      <Show when={props.group.kind === "manual" && props.group.manualId}>
        {(manualId) => (
          <Menu.Item onSelect={() => tabGroups.ungroupManual(manualId())}>
            <span>{language.t("tabs.groups.ungroup")}</span>
          </Menu.Item>
        )}
      </Show>
      <Show when={props.group.allTabs.length > 0}>
        <Menu.Item onSelect={() => tabGroups.closeGroup(props.group)}>
          <span>{language.t("tabs.groups.closeGroup")}</span>
        </Menu.Item>
      </Show>
    </>
  )
}

export function TabGroupHeaderLookup(props: { groupKey: string }) {
  const tabGroups = useTabGroups()

  return <Show when={tabGroups.groupOfKey(props.groupKey)}>{(group) => <TabGroupHeader group={group()} />}</Show>
}

export function TabGroupHeader(props: { group: ComputedTabGroup }) {
  const tabGroups = useTabGroups()
  const language = useLanguage()
  const [menu, setMenu] = createStore({ open: false })
  const count = () => props.group.allTabs.length
  const shiftY = () => tabGroups.headerShiftY(props.group.key)

  return (
    <div
      data-tab-group-header
      data-orientation="vertical"
      data-group-key={props.group.key}
      data-group-color={props.group.color}
      data-drop-over={tabGroups.isJoinTarget(props.group.key) ? "true" : undefined}
      style={shiftY() ? { transform: `translate3d(0, ${shiftY()}px, 0)` } : undefined}
      class="group/group-row relative flex w-full min-w-0 shrink-0 select-none items-center gap-1.5 rounded-[6px]"
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu("open", true)
      }}
    >
      <button
        type="button"
        aria-expanded={!props.group.collapsed}
        onClick={() => tabGroups.toggleCollapsed(props.group.key)}
        class="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[6px] text-start focus-visible:-outline-offset-2"
      >
        <span data-tab-group-chip data-group-color={props.group.color} class="max-w-full min-w-0">
          <span class="min-w-0 truncate" dir="auto">
            {props.group.name}
          </span>
        </span>
        <Show when={props.group.collapsed && count() > 0}>
          <span class="shrink-0 text-[11px] leading-[var(--line-height-compact)] text-v2-text-text-faint">
            {count()}
          </span>
        </Show>
        <Icon
          name="chevron-down"
          class="ms-auto shrink-0 text-v2-icon-icon-muted opacity-0 transition-[transform,opacity] duration-[120ms] ease-out motion-reduce:transition-none group-hover/group-row:opacity-100"
          classList={{ "-rotate-90 rtl:rotate-90 opacity-100": props.group.collapsed }}
        />
      </button>
      <Menu
        modal={false}
        gutter={4}
        placement="bottom-end"
        open={menu.open}
        onOpenChange={(open) => setMenu("open", open)}
      >
        <Menu.Trigger
          as={IconButton}
          variant="ghost-muted"
          size="small"
          data-group-menu-trigger
          aria-label={language.t("common.moreOptions")}
          icon={<Icon name="outline-dots" />}
          class="shrink-0 opacity-0 group-hover/group-row:opacity-100 data-[expanded]:opacity-100"
        />
        <Menu.Portal>
          <Menu.Content class="w-48">
            <GroupEditorMenuItems group={props.group} />
          </Menu.Content>
        </Menu.Portal>
      </Menu>
    </div>
  )
}

export function TabAddToGroupMenuItems(props: { tab: Tab }) {
  const tabGroups = useTabGroups()
  const language = useLanguage()
  const assigned = () => tabGroups.manualGroupOf(props.tab)

  return (
    <Show
      when={tabGroups.manualGroups().length > 0}
      fallback={
        <Menu.Item onSelect={() => tabGroups.createManualGroup([props.tab])}>{language.t("tabs.groups.new")}</Menu.Item>
      }
    >
      <Menu.Sub gutter={4} overflowPadding={16} overlap>
        <Menu.SubTrigger class="[&_[data-slot=menu-v2-item-chevron]]:text-v2-icon-icon-muted">
          <span>{language.t("tabs.groups.addToGroup")}</span>
        </Menu.SubTrigger>
        <Menu.Portal>
          <Menu.SubContent class="min-w-[164px]">
            <Menu.Item onSelect={() => tabGroups.createManualGroup([props.tab])}>
              <Icon name="plus" />
              <span>{language.t("tabs.groups.new")}</span>
            </Menu.Item>
            <Menu.Separator />
            <For each={tabGroups.manualGroups()}>
              {(group) => (
                <Menu.CheckboxItem
                  closeOnSelect
                  checked={assigned() === group.id}
                  onChange={(checked) => tabGroups.assignTabToManualGroup(props.tab, checked ? group.id : undefined)}
                >
                  <span data-group-color={group.color} class="inline-flex items-center">
                    <span data-group-swatch class="size-2.5 shrink-0 rounded-full" />
                  </span>
                  <span class="min-w-0 truncate" dir="auto">
                    {group.name}
                  </span>
                </Menu.CheckboxItem>
              )}
            </For>
            <Show when={assigned()}>
              <Menu.Separator />
              <Menu.Item onSelect={() => tabGroups.assignTabToManualGroup(props.tab, undefined)}>
                <span>{language.t("tabs.groups.removeFromGroup")}</span>
              </Menu.Item>
            </Show>
          </Menu.SubContent>
        </Menu.Portal>
      </Menu.Sub>
    </Show>
  )
}

export function TabGroupingMenu() {
  const tabGroups = useTabGroups()
  const language = useLanguage()

  return (
    <Menu gutter={4} modal={false} placement="bottom-end">
      <Menu.Trigger
        as="button"
        type="button"
        aria-label={language.t("tabs.groups.menu")}
        title={language.t("tabs.groups.menu")}
        data-action="tab-groups-menu"
        class="my-auto flex size-5 shrink-0 items-center justify-center rounded-[4px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-icon-icon-base focus-visible:-outline-offset-2 [app-region:no-drag]"
      >
        <Icon name="sliders" />
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Content class="min-w-[168px]">
          <Menu.Group>
            <Menu.GroupLabel>{language.t("tabs.groups.groupBy")}</Menu.GroupLabel>
            <Menu.RadioGroup
              value={tabGroups.mode()}
              onChange={(value) => {
                const next = TAB_GROUP_MODES.find((item) => item === value)

                if (next) tabGroups.setMode(next)
              }}
            >
              <For each={TAB_GROUP_MODES}>
                {(modeOption) => (
                  <Menu.RadioItem closeOnSelect value={modeOption}>
                    {language.t(`tabs.groups.mode.${modeOption}`)}
                  </Menu.RadioItem>
                )}
              </For>
            </Menu.RadioGroup>
          </Menu.Group>
          <Show when={tabGroups.effectiveMode() === "none"}>
            <Menu.Separator />
            <Menu.Item onSelect={() => tabGroups.createManualGroup()}>
              <Icon name="plus" />
              <span>{language.t("tabs.groups.new")}</span>
            </Menu.Item>
          </Show>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}

export function TabFilterInput(props: { trailing?: JSX.Element }) {
  const tabGroups = useTabGroups()
  const language = useLanguage()
  let inputRef: HTMLInputElement | undefined

  return (
    <div data-slot="sidebar-search-input" class="min-w-0 flex-1">
      <TextInput
        ref={(el) => {
          inputRef = el
        }}
        type="text"
        dir="auto"
        appearance="base"
        surface="layer-1"
        class="!w-full min-w-0 [app-region:no-drag]"
        leadingIcon={<Icon name="magnifying-glass" />}
        showClearButton={tabGroups.query().length > 0}
        clearIcon="close"
        onClearClick={() => {
          tabGroups.setQuery("")
          inputRef?.focus()
        }}
        trailing={props.trailing}
        aria-label={language.t("tabs.groups.filter.placeholder")}
        placeholder={language.t("tabs.groups.filter.placeholder")}
        spellcheck={false}
        autocomplete="off"
        value={tabGroups.query()}
        onInput={(event) => tabGroups.setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return

          if (tabGroups.query()) {
            event.preventDefault()
            tabGroups.setQuery("")

            return
          }

          inputRef?.blur()
        }}
      />
    </div>
  )
}

export function VerticalTabGroupsControls() {
  return (
    <div class="my-2.5 flex w-full shrink-0 items-center">
      <TabFilterInput trailing={<TabGroupingMenu />} />
    </div>
  )
}
