import { contextGroupLabel } from "./context-group-label"
import { factsOf, sameFileFact, summarize, type FileFact } from "../timeline/facts"
// Current Session tool presentation grouped by visual family.
import { createEffect, createMemo, createSignal, For, onCleanup, Show, Index, on, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { createTwoFilesPatch, diffLines } from "diff"
import { Dynamic } from "solid-js/web"
import { useData } from "../context"
import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { BasicTool, GenericTool } from "../components/basic-tool"
import { createDisclosure } from "../components/disclosure"
import { Icon } from "@mdevs/mai-ui/icon"
import { getFilename } from "@mdevs/mai-util/path"
import { TextShimmer } from "@mdevs/mai-ui/text-shimmer"
import { AnimatedNumber } from "@mdevs/mai-ui/animated-number"
import { changedFileDiff } from "../components/apply-patch-file"
import type {
  FileDiffInfo,
  SessionMessageAssistantReasoning,
  SessionMessageAssistantTool,
} from "@mdevs/mai-client/promise"
import {
  currentToolError,
  currentToolGroupedRead,
  currentToolImages,
  currentToolInput,
  currentToolMetadata,
  currentToolOutput,
} from "../message/current-tool-state"
import { AssistantReasoningContent } from "../message/message-content"
import { GroupMcpApps } from "./mcp-app-view"
import { ToolResultImages } from "./tool-result-images"

import {
  toolInput,
  toolMetadata,
  readArgs,
  currentSkillName,
  scrollParent,
  isFileChangeTool,
  samePatchFile,
  currentContextToolTrigger,
  ToolRegistry,
  ToolDisplay,
} from "./tool-base"

export type ContextGroupPart =
  | SessionMessageAssistantTool
  | (SessionMessageAssistantReasoning & { id: string; streaming?: boolean })
  | { type: "notice" | "shell" | "text"; id: string; render: () => JSX.Element }
  | { type: "file"; id: string; file: FileFact; render: () => JSX.Element }

export function CurrentContextToolGroup(props: {
  parts: ContextGroupPart[]
  busy: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onSizeChange?: () => void
  reasoningDefaultOpen?: boolean
  reasoningOpen?: (id: string) => boolean | undefined
  onReasoningOpenChange?: (id: string, open: boolean) => void
  toolDefaultOpen?: (tool: SessionMessageAssistantTool) => boolean | undefined
  toolOpen?: (id: string) => boolean | undefined
  onToolOpenChange?: (id: string, open: boolean) => void
  fileOpen?: (path: string) => boolean | undefined
  onFileOpenChange?: (path: string, open: boolean) => void
  patchGroupKey?: (tools: SessionMessageAssistantTool[]) => string
}) {
  const i18n = useI18n()
  const data = useData()
  const tools = createMemo(() => props.parts.filter((part) => part.type === "tool"))

  const pending = createMemo(
    () => props.busy || tools().some((tool) => tool.state.status === "streaming" || tool.state.status === "running"),
  )

  const reasoning = createMemo(() => props.parts.flatMap((part) => (part.type === "reasoning" ? [part] : [])))
  // Thoughts alone are not finished work yet, so the live group reads as Thinking, in place of Working, rather than
  // "Used 1 Thought".
  const thinking = createMemo(() => props.busy && reasoning().length > 0 && reasoning().length === props.parts.length)
  const [now, setNow] = createSignal(Date.now())

  createEffect(() => {
    if (!thinking()) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    onCleanup(() => clearInterval(timer))
  })

  const elapsed = createMemo(() => {
    const started = reasoning()[0]?.time?.created

    if (!thinking() || started === undefined) return ""
    const total = Math.max(0, Math.floor((now() - started) / 1000))
    const numfmt = new Intl.NumberFormat(i18n.locale())

    if (total < 60) return i18n.t("ui.message.duration.seconds", { count: numfmt.format(total) })

    if (total < 3600)
      return i18n.t("ui.message.duration.minutesSeconds", {
        minutes: numfmt.format(Math.floor(total / 60)),
        seconds: numfmt.format(total % 60),
      })

    return i18n.t("ui.message.duration.hoursMinutes", {
      hours: numfmt.format(Math.floor(total / 3600)),
      minutes: numfmt.format(Math.floor(total / 60) % 60),
    })
  })

  const label = createMemo(() => {
    if (thinking()) {
      const text = i18n.t("ui.sessionTurn.status.thinking")

      return { text, title: text, before: "", count: undefined, between: "", after: "" }
    }

    return contextGroupLabel(props.parts, i18n, data.flag("full_codemode"))
  })

  const items = createMemo(() =>
    (props.open ? props.parts : []).reduce<
      (SessionMessageAssistantTool[] | Exclude<ContextGroupPart, SessionMessageAssistantTool>)[]
    >((groups, tool) => {
      if (tool.type !== "tool") {
        groups.push(tool)

        return groups
      }

      const previous = groups.at(-1)

      if (isFileChangeTool(tool) && Array.isArray(previous) && previous[0] && isFileChangeTool(previous[0])) {
        previous.push(tool)

        return groups
      }

      if (
        currentToolGroupedRead(tool) &&
        Array.isArray(previous) &&
        previous[0] &&
        currentToolGroupedRead(previous[0])
      ) {
        previous.push(tool)

        return groups
      }

      if (
        tool.name === "skill" &&
        tool.state.status !== "error" &&
        currentSkillName(tool) &&
        Array.isArray(previous) &&
        previous?.[0]?.name === "skill" &&
        previous[0].state.status !== "error" &&
        currentSkillName(previous[0])
      ) {
        previous.push(tool)

        return groups
      }

      groups.push([tool])

      return groups
    }, []),
  )

  const patchKeys = createMemo(() => {
    const keys = new Map<SessionMessageAssistantTool, string>()
    items().forEach((item) => {
      if (!Array.isArray(item) || !item[0] || !isFileChangeTool(item[0])) return
      const key = props.patchGroupKey?.(item) ?? item[0].id
      item.forEach((tool) => keys.set(tool, key))
    })

    return keys
  })

  let root: HTMLDivElement | undefined

  const change = (open: boolean) => {
    // Collapsing from the stuck header would leave the viewport far below the group, so keep the header in place.
    // Scroll before collapsing because the shorter content would clamp the scroll position first.
    const trigger = root?.querySelector(':scope > [data-component="collapsible"] > [data-slot="collapsible-trigger"]')

    // The header rests its top margin away from the group's top, above it here. Anything past that is how far it is stuck.
    const stuck =
      !open && root && trigger
        ? trigger.getBoundingClientRect().top -
          root.getBoundingClientRect().top -
          parseFloat(getComputedStyle(trigger).marginTop)
        : 0

    if (stuck > 0 && root) scrollParent(root)?.scrollBy({ top: -stuck, behavior: "instant" })
    props.onOpenChange(open)
    props.onSizeChange?.()
  }

  return (
    <div
      ref={root}
      data-component="collapsed-tool-group"
      data-timeline-part-ids={props.parts.map((part) => part.id).join(",")}
    >
      <BasicTool
        icon="glasses"
        status={pending() ? "running" : "completed"}
        compact
        hasContent
        allowOpenWhilePending
        open={props.open}
        onOpenChange={change}
        trigger={
          <div data-component="context-tool-group-trigger" aria-label={label().text}>
            <span data-slot="context-tool-group-title">
              <Show when={label().before || label().count || label().between}>
                <span data-slot="context-tool-group-usage">
                  <Show when={label().before}>
                    {(before) => <span data-slot="context-tool-group-prefix">{before()}</span>}
                  </Show>
                  <Show when={label().count}>
                    {(count) => (
                      <span data-slot="context-tool-group-count">
                        <AnimatedNumber value={count()} />
                      </span>
                    )}
                  </Show>
                  <Show when={label().between}>
                    {(between) => <span data-slot="context-tool-group-prefix">{between()}</span>}
                  </Show>
                </span>
              </Show>
              <Show when={label().title}>
                {(title) => (
                  <span data-slot="basic-tool-tool-title">
                    <Show when={thinking()} fallback={title()}>
                      <TextShimmer text={title()} active />
                    </Show>
                  </span>
                )}
              </Show>
              <Show when={elapsed()}>{(value) => <span data-slot="basic-tool-tool-subtitle">{value()}</span>}</Show>
              <Show when={label().after}>
                {(after) => <span data-slot="context-tool-group-prefix">{after()}</span>}
              </Show>
            </span>
          </div>
        }
      >
        <div data-component="context-tool-group-list">
          <Index each={items()}>
            {(item) => {
              const group = createMemo(() => {
                const value = item()

                return Array.isArray(value) ? value : undefined
              })

              const reasoning = createMemo(() => {
                const value = item()

                return !Array.isArray(value) && value.type === "reasoning" ? value : undefined
              })

              // A change keeps its card while progress reports rebuild the list around it.
              const file = createMemo(
                () => {
                  const value = item()

                  return !Array.isArray(value) && value.type === "file" ? value : undefined
                },
                undefined,
                {
                  equals: (previous, next) =>
                    previous === next || (!!previous && !!next && sameFileFact(previous.file, next.file)),
                },
              )

              const callback = createMemo(() => {
                const value = item()

                return !Array.isArray(value) &&
                  (value.type === "notice" || value.type === "shell" || value.type === "text")
                  ? value
                  : undefined
              })

              return (
                <Show
                  when={group()}
                  fallback={
                    <Show
                      when={reasoning()}
                      fallback={
                        <Show
                          when={file()}
                          keyed
                          fallback={
                            <Show when={callback()}>
                              {(part) => <div data-slot="context-tool-group-item">{part().render()}</div>}
                            </Show>
                          }
                        >
                          {(part) => (
                            <div
                              data-slot="context-tool-group-item"
                              data-script-change={part.file.via === "script" ? "" : undefined}
                            >
                              {part.render()}
                            </div>
                          )}
                        </Show>
                      }
                    >
                      {(part) => (
                        <div data-slot="context-tool-group-item">
                          <AssistantReasoningContent
                            id={part().id}
                            content={part()}
                            streaming={part().streaming ?? false}
                            // The group already reads as Thinking, so opening it shows the thoughts themselves.
                            defaultOpen={thinking() || props.reasoningDefaultOpen}
                            open={props.reasoningOpen?.(part().id)}
                            onOpenChange={(open) => props.onReasoningOpenChange?.(part().id, open)}
                            onContentRendered={props.onSizeChange}
                          />
                        </div>
                      )}
                    </Show>
                  }
                >
                  {(group) => {
                    const tool = createMemo(() => group()[0]!)
                    const trigger = createMemo(() => currentContextToolTrigger(tool(), i18n))

                    const skills = createMemo(() =>
                      group().flatMap((item) => {
                        const name = currentSkillName(item)

                        return name ? [name] : []
                      }),
                    )

                    const marker = "__MAI_CODE_LOADED_SKILL__"

                    const loaded = createMemo(() =>
                      i18n.plural("ui.tool.loadedSkills", skills().length, { name: marker }),
                    )

                    return (
                      <div data-slot="context-tool-group-item">
                        <Show
                          when={!currentToolGroupedRead(tool())}
                          fallback={
                            <CurrentReadToolGroup
                              tools={group()}
                              open={props.toolOpen?.(tool().id)}
                              onOpenChange={(open) => props.onToolOpenChange?.(tool().id, open)}
                              onSizeChange={props.onSizeChange}
                            />
                          }
                        >
                          <Show
                            when={tool().state.status !== "error" && ["glob", "grep", "list"].includes(tool().name)}
                            fallback={
                              <Show
                                when={
                                  tool().name === "skill" && group().length > 1 && skills().length === group().length
                                }
                                fallback={
                                  <Show
                                    when={isFileChangeTool(tool())}
                                    fallback={
                                      <ToolDisplay
                                        id={tool().id}
                                        tool={tool().name}
                                        input={currentToolInput(tool())}
                                        metadata={currentToolMetadata(tool())}
                                        output={currentToolOutput(tool())}
                                        error={currentToolError(tool())}
                                        status={tool().state.status}
                                        defaultOpen={props.toolDefaultOpen?.(tool()) ?? false}
                                        open={props.toolOpen?.(tool().id) ?? props.toolDefaultOpen?.(tool())}
                                        onOpenChange={(open) => props.onToolOpenChange?.(tool().id, open)}
                                        deferContent
                                        virtualizeDiff={false}
                                        onContentRendered={props.onSizeChange}
                                        grouped
                                      />
                                    }
                                  >
                                    <CurrentFileToolGroup
                                      tools={group()}
                                      fileOpen={
                                        props.fileOpen &&
                                        ((path) => props.fileOpen?.(`${patchKeys().get(tool())}:${path}`))
                                      }
                                      onFileOpenChange={
                                        props.onFileOpenChange &&
                                        ((path, open) =>
                                          props.onFileOpenChange?.(`${patchKeys().get(tool())}:${path}`, open))
                                      }
                                      onSizeChange={props.onSizeChange}
                                    />
                                  </Show>
                                }
                              >
                                <div
                                  data-component="tool-loaded-item"
                                  data-timeline-part-ids={group()
                                    .map((item) => item.id)
                                    .join(",")}
                                  aria-label={i18n.plural("ui.tool.loadedSkills", skills().length, {
                                    name: skills().join(", "),
                                  })}
                                >
                                  <span data-slot="tool-loaded-label" aria-hidden="true">
                                    {loaded().split(marker)[0]?.trim()}
                                  </span>
                                  <span data-slot="tool-loaded-value" aria-hidden="true">
                                    <For each={skills()}>
                                      {(name, index) => (
                                        <>
                                          <Show when={index() > 0}>, </Show>
                                          <TextShimmer
                                            as="span"
                                            text={name}
                                            active={["streaming", "running"].includes(group()[index()]!.state.status)}
                                          />
                                        </>
                                      )}
                                    </For>
                                  </span>
                                  <Show when={loaded().split(marker)[1]?.trim()}>
                                    {(suffix) => (
                                      <span data-slot="tool-loaded-kind" aria-hidden="true">
                                        {suffix()}
                                      </span>
                                    )}
                                  </Show>
                                </div>
                              </Show>
                            }
                          >
                            <div data-component="tool-trigger">
                              <div data-slot="basic-tool-tool-trigger-content">
                                <div data-slot="basic-tool-tool-info">
                                  <div data-slot="basic-tool-tool-info-structured">
                                    <div data-slot="basic-tool-tool-info-main">
                                      <span data-slot="basic-tool-tool-title">
                                        <TextShimmer
                                          text={trigger().title}
                                          active={
                                            tool().state.status === "streaming" || tool().state.status === "running"
                                          }
                                        />
                                      </span>
                                      <Show when={trigger().subtitle}>
                                        {(subtitle) => <span data-slot="basic-tool-tool-subtitle">{subtitle()}</span>}
                                      </Show>
                                      <For each={trigger().args}>
                                        {(arg) => <span data-slot="basic-tool-tool-arg">{arg}</span>}
                                      </For>
                                    </div>
                                    <Show when={trigger().matches}>
                                      {(matches) => (
                                        <>
                                          <span data-slot="context-tool-group-dot" />
                                          <span data-slot="context-tool-group-matches">{matches()}</span>
                                        </>
                                      )}
                                    </Show>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </Show>
                        </Show>
                      </div>
                    )
                  }}
                </Show>
              )
            }}
          </Index>
        </div>
      </BasicTool>
      <ToolResultImages images={tools().flatMap(currentToolImages)} onContentRendered={props.onSizeChange} />
      <GroupMcpApps tools={tools()} onContentRendered={props.onSizeChange} />
    </div>
  )
}

export function CurrentReadToolGroup(props: {
  tools: SessionMessageAssistantTool[]
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onSizeChange?: () => void
  /** Names each file once, and up to this many while closed; past that the closed row says how many files. */
  names?: number
}) {
  const i18n = useI18n()
  const [state, setState] = createStore({ truncated: false })
  const disclosure = createDisclosure({ open: () => props.open, onOpenChange: (open) => props.onOpenChange?.(open) })
  const open = disclosure.open

  const pending = createMemo(() =>
    props.tools.some((tool) => tool.state.status === "streaming" || tool.state.status === "running"),
  )

  const files = createMemo(() => {
    const reads = props.tools.flatMap((tool) => {
      const input = toolInput(currentToolInput(tool))
      const name = getFilename(input.path ?? "")

      return name ? [{ id: tool.id, path: input.path ?? "", name, args: readArgs(input) }] : []
    })

    if (props.names === undefined) return reads

    // A file read in several ranges is named once, without one range standing for the rest.
    return [
      ...reads
        .reduce((unique, file) => {
          const seen = unique.get(file.path)

          return unique.set(file.path, seen ? { ...seen, args: [] } : file)
        }, new Map<string, (typeof reads)[number]>())
        .values(),
    ]
  })

  const summary = createMemo(() => {
    const count = summarize(factsOf(props.tools)).readFiles.length

    return props.names !== undefined && !open() && count > props.names
      ? i18n.plural("ui.timeline.activity.files", count)
      : undefined
  })

  const expandable = () => open() || state.truncated || !!summary()

  let list: HTMLSpanElement | undefined

  const measure = () => {
    if (!list || open()) return
    setState("truncated", list.scrollWidth > list.clientWidth)
  }

  createResizeObserver(() => list, measure)
  createEffect(on(files, measure))

  const toggle = () => {
    if (!expandable()) return
    disclosure.toggle()
    props.onSizeChange?.()
  }

  return (
    <div
      data-component="read-tool-group"
      data-timeline-part-ids={props.tools.map((tool) => tool.id).join(",")}
      data-expanded={open() ? "true" : undefined}
      role={expandable() ? "button" : undefined}
      tabIndex={expandable() ? 0 : undefined}
      aria-expanded={expandable() ? open() : undefined}
      onClick={toggle}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        toggle()
      }}
    >
      <div data-component="tool-trigger">
        <div data-slot="basic-tool-tool-trigger-content">
          <div data-slot="basic-tool-tool-info">
            <div data-slot="basic-tool-tool-info-structured">
              <div data-slot="basic-tool-tool-info-main">
                <span data-slot="basic-tool-tool-title">
                  <TextShimmer text={i18n.t("ui.tool.read")} active={pending()} />
                </span>
                <span ref={list} data-slot="basic-tool-tool-subtitle">
                  <Show
                    when={summary()}
                    fallback={
                      <Index each={files()}>
                        {(file, index) => (
                          <>
                            <Show when={index > 0}> </Show>
                            <span data-slot="read-tool-group-file" data-timeline-part-id={file().id}>
                              {file().name}
                              <For each={file().args}>
                                {(arg) => <span data-slot="basic-tool-tool-arg">{` ${arg}`}</span>}
                              </For>
                              <Show when={index < files().length - 1}>,</Show>
                            </span>
                          </>
                        )}
                      </Index>
                    }
                  >
                    {(text) => text()}
                  </Show>
                </span>
              </div>
            </div>
          </div>
        </div>
        <Show when={expandable()}>
          <span data-slot="read-tool-group-arrow" aria-hidden="true">
            <Icon name="fill-triangle-down" />
          </span>
        </Show>
      </div>
    </div>
  )
}

export function CurrentFileToolGroup(props: {
  tools: SessionMessageAssistantTool[]
  fileOpen?: (path: string) => boolean | undefined
  onFileOpenChange?: (path: string, open: boolean) => void
  onSizeChange?: () => void
}) {
  const files = createMemo((previous: { key: string; toolID: string; value: FileDiffInfo }[]) => {
    const next = props.tools.flatMap((tool) => {
      const files = toolMetadata(currentToolMetadata(tool)).files ?? []

      // Invalid entries render nothing, but metadata files still replace the input-derived preview.
      if (files.length > 0)
        return files.flatMap((value, index) =>
          changedFileDiff(value) ? [{ key: `${tool.id}:${index}`, toolID: tool.id, value }] : [],
        )
      const input = toolInput(currentToolInput(tool))

      if (input.path === undefined) return []

      if (tool.name === "edit" && input.oldString !== undefined && input.newString !== undefined) {
        const changes = diffLines(input.oldString, input.newString)

        const additions = changes
          .filter((change) => change.added)
          .reduce((total, change) => total + (change.count ?? 0), 0)

        const deletions = changes
          .filter((change) => change.removed)
          .reduce((total, change) => total + (change.count ?? 0), 0)

        if (additions === 0 && deletions === 0) return []

        return [
          {
            key: `${tool.id}:0`,
            toolID: tool.id,
            value: {
              file: input.path,
              patch: createTwoFilesPatch(input.path, input.path, input.oldString, input.newString),
              additions,
              deletions,
              status: "modified" as const,
            },
          },
        ]
      }

      if (tool.name !== "write" || !input.content) return []

      return [
        {
          key: `${tool.id}:0`,
          toolID: tool.id,
          value: {
            file: input.path,
            patch: createTwoFilesPatch(input.path, input.path, "", input.content),
            additions: input.content.split("\n").length - Number(input.content.endsWith("\n")),
            deletions: 0,
            status: "modified" as const,
          },
        },
      ]
    })

    const updates = new Map(next.map((entry) => [entry.key, entry.value]))
    const existing = new Set(previous.map((entry) => entry.key))
    const owners = new Set(props.tools.map((tool) => tool.id))

    const result = [
      ...previous.flatMap((entry) => {
        if (!owners.has(entry.toolID)) return []
        const value = updates.get(entry.key)

        if (!value || samePatchFile(value, entry.value)) return [entry]

        return [{ ...entry, value }]
      }),
      ...next.filter((entry) => !existing.has(entry.key)),
    ]

    return result.length === previous.length && result.every((entry, index) => entry === previous[index])
      ? previous
      : result
  }, [])

  const metadata = createMemo(() => ({
    files: files().map((entry) => entry.value),
  }))

  const pending = createMemo(() =>
    props.tools.some((tool) => tool.state.status === "streaming" || tool.state.status === "running"),
  )

  const render = ToolRegistry.render("patch") ?? GenericTool

  const tool = createMemo(() => {
    const name = props.tools[0]?.name

    return name === "edit" || name === "write" ? name : "patch"
  })

  return (
    <div
      data-component="tool-part-wrapper"
      data-timeline-part-id={props.tools.length === 1 ? props.tools[0]?.id : undefined}
      data-timeline-part-ids={props.tools.length > 1 ? props.tools.map((tool) => tool.id).join(",") : undefined}
    >
      <Dynamic
        component={render}
        tool={tool()}
        input={{}}
        metadata={metadata()}
        status={pending() ? "running" : "completed"}
        fileOpen={props.fileOpen}
        onFileOpenChange={props.onFileOpenChange}
        deferContent
        virtualizeDiff={false}
        onContentRendered={props.onSizeChange}
      />
    </div>
  )
}

/**
 * Where a script's Output row goes, from the timeline's rows (`scriptOutputLayout`): after its last change when its
 * changes are drawn right after it, else under its steps.
 */
