import { checksum } from "@mdevs/mai-util/encode"
import { createEffect, createSignal, For, type Setter } from "solid-js"
import { render } from "solid-js/web"
import { Icon } from "@mdevs/mai-ui/icon"
import { IconButton } from "@mdevs/mai-ui/icon-button"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import type { Block, Projection } from "./markdown-stream"
import {
  highlightStreamingCode,
  MarkdownWorkerDisposedError,
  MarkdownWorkerSupersededError,
  MarkdownWorkerUnavailableError,
} from "./markdown-worker"
import { type MarkdownToken } from "./markdown-worker-protocol"
import { type RenderedCodeState } from "./markdown-code-state"
import { getCachedMarkdown, getReadyMarkdown, touchCachedMarkdown, type MarkdownCacheEntry } from "./markdown-cache"
import { inlineCodeKind } from "./markdown-inline-code-kind"
import {
  INITIAL_CODE_DECORATION_STATE,
  transitionCodeDecoration,
  viewCodeDecoration,
  type CodeDecorationEffect,
  type CodeDecorationEvent,
} from "./markdown-code-machine"
import { renderMermaidSvg } from "./markdown-mermaid"
import { createMarkdownRenderer } from "./markdown-solid"
import {
  type MarkdownCodeBlock,
  type MarkdownCodeBlockMatch,
  type MarkdownCodeBlocks,
  type OpenMarkdownLocalFile,
  type MarkdownLocalFileExists,
} from "../context/markdown"
import { mediaMentionPath } from "./markdown-image"
import { sessionReferenceClipboardText } from "./markdown-session-links"
import { markdownClipboardHtml } from "./markdown-clipboard"
import { createCopyFeedback } from "./copy"

export type RenderedBlock =
  | (MarkdownCacheEntry & { key: string; mode: Exclude<Block["mode"], "code"> })
  | {
      key: string
      mode: "code"
      raw: string
      hash: string
      language: string
      complete: boolean
      generation: number
      stable: MarkdownToken[]
      unstable: MarkdownToken[]
    }

export type RenderResult = {
  text: string
  blocks: RenderedBlock[]
  ready: boolean
  /** Rendered from a live projection, so a stream that ends still waits for its settled render. */
  live?: boolean
}

export const renderedCodeTokens = new WeakMap<HTMLDivElement, RenderedCodeState>()

export const renderedMarkdown = new WeakMap<
  HTMLDivElement,
  { renderer: ReturnType<typeof createMarkdownRenderer>; raw: string }
>()

export type InlineCodeCheck = { pending?: Promise<void> }

export const inlineCodeChecks = new WeakMap<HTMLDivElement, InlineCodeCheck>()

export function escape(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export function fallback(markdown: string) {
  return escape(markdown).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>")
}

export async function code(text: string, language: string | undefined, key: string, complete = false) {
  try {
    const result = await highlightStreamingCode(key, text, language ?? "text", complete)

    return {
      language: result.language,
      generation: result.generation,
      stable: result.stable,
      unstable: result.unstable,
    }
  } catch (error) {
    if (
      !(error instanceof MarkdownWorkerDisposedError) &&
      !(error instanceof MarkdownWorkerSupersededError) &&
      !(error instanceof MarkdownWorkerUnavailableError)
    )
      console.error("Markdown highlighting worker failed", error)

    const fallbackToken: MarkdownToken = [text, ""]

    return { language: language ?? "text", generation: 0, stable: [], unstable: [fallbackToken] }
  }
}

export type CodeLabels = {
  copy: string
  copied: string
  maximize: string
  wrap: string
  unwrap: string
}

export type CodeButtonState = {
  setLabels: Setter<CodeLabels>
  /** Only a copy button copies. */
  copy?: (text: string) => void
  dispose: () => void
}

export const codeButtonState = new WeakMap<HTMLElement, CodeButtonState>()

export const urlPattern = /^https?:\/\/[^\s<>()`"']+$/

export function codeUrl(text: string) {
  const href = text.trim().replace(/[),.;!?]+$/, "")

  if (!urlPattern.test(href)) return

  try {
    const url = new URL(href)

    return url.toString()
  } catch {
    return
  }
}

export function createCopyButton(labels: CodeLabels) {
  const host = document.createElement("div")
  host.setAttribute("data-slot", "markdown-copy-button")

  const state: Partial<CodeButtonState> = {}

  const dispose = render(() => {
    const [labelState, setLabels] = createSignal(labels, { equals: false })
    const copy = createCopyFeedback()
    state.setLabels = setLabels
    state.copy = copy.copy
    createEffect(() => {
      if (copy.copied()) return host.setAttribute("data-copied", "true")
      host.removeAttribute("data-copied")
    })

    return <MarkdownCopyButton labels={labelState()} copied={copy.copied()} />
  }, host)

  state.dispose = dispose
  // SAFETY: `render` runs its function synchronously, so `setLabels` and `copy` are assigned before this line.
  codeButtonState.set(host, state as CodeButtonState)

  return host
}

export function MarkdownCopyButton(props: { labels: CodeLabels; copied: boolean }) {
  const label = () => (props.copied ? props.labels.copied : props.labels.copy)

  return (
    <Tooltip placement="top" value={label()} forceOpen={props.copied || undefined}>
      <IconButton
        type="button"
        size="normal"
        variant="ghost-muted"
        aria-label={label()}
        icon={
          <>
            <Icon name="copy" data-copy-icon />
            <Icon name="check" data-check-icon />
          </>
        }
      />
    </Tooltip>
  )
}

// A block's own wrap choice lives in its `data-wrap`; without one it follows the provider's default.
export function createWrapButton(wrapper: HTMLElement, labels: CodeLabels, wrapDefault: () => boolean) {
  const host = document.createElement("div")
  host.setAttribute("data-slot", "markdown-wrap-button")

  const state: Partial<CodeButtonState> = {}

  const dispose = render(() => {
    const [labelState, setLabels] = createSignal(labels, { equals: false })
    const [override, setOverride] = createSignal<boolean>()
    const wrapped = () => override() ?? wrapDefault()
    const label = () => (wrapped() ? labelState().unwrap : labelState().wrap)
    state.setLabels = setLabels

    const toggle = () => {
      const next = !wrapped()
      // Choosing the default again follows the setting from then on.
      const value = next === wrapDefault() ? undefined : next
      setOverride(value)

      if (value === undefined) return delete wrapper.dataset.wrap
      wrapper.dataset.wrap = String(value)
    }

    return (
      <Tooltip placement="top" value={label()}>
        <IconButton
          type="button"
          size="normal"
          variant="ghost-muted"
          aria-label={label()}
          icon={<Icon name="text-wrap" />}
          onClick={toggle}
        />
      </Tooltip>
    )
  }, host)

  state.dispose = dispose
  // SAFETY: `render` runs its function synchronously, so the setter is assigned before this line.
  codeButtonState.set(host, state as CodeButtonState)

  return host
}

export function appendCodeButtons(wrapper: HTMLElement, labels: CodeLabels, wrapDefault: () => boolean) {
  const toolbar = document.createElement("div")
  toolbar.setAttribute("data-slot", "markdown-code-toolbar")
  toolbar.append(createWrapButton(wrapper, labels, wrapDefault), createCopyButton(labels))
  wrapper.append(toolbar)
  codeOverflow()?.observe(wrapper)
}

// The wrap button shows only on a block whose lines are wider than the block. Each check measures the blocks unwrapped
// in one synchronous layout and restores them before the observer compares sizes again, so it reports no resize.
let overflowObserver: ResizeObserver | undefined

export function codeOverflow() {
  if (typeof ResizeObserver === "undefined") return
  overflowObserver ??= new ResizeObserver((entries) =>
    measureCodeOverflow(entries.map((entry) => entry.target).filter((el) => el instanceof HTMLElement)),
  )

  return overflowObserver
}

export function isCodeWrapped(wrapper: HTMLElement) {
  if (wrapper.dataset.wrap === "true") return true

  if (wrapper.dataset.wrap === "false") return false

  return !!wrapper.closest('[data-component="markdown"][data-code-wrap]')
}

export function measureCodeOverflow(wrappers: HTMLElement[]) {
  // Unwrapped blocks already lay out at their unwrapped width, so reading them directly in the observer
  // avoids forcing a style recalculation and layout.
  const wrapped = wrappers.filter(isCodeWrapped)
  wrapped.forEach((wrapper) => wrapper.toggleAttribute("data-code-measure", true))

  const overflow = wrappers.map((wrapper) => {
    const pre = wrapper.querySelector(":scope > pre")

    return !!pre && pre.scrollWidth > pre.clientWidth
  })

  wrapped.forEach((wrapper) => wrapper.removeAttribute("data-code-measure"))
  wrappers.forEach((wrapper, index) => {
    if (wrapper.hasAttribute("data-code-overflow") !== overflow[index])
      wrapper.toggleAttribute("data-code-overflow", overflow[index])
  })
}

// A line can grow wider without the block resizing, so a hovered block checks again before its buttons show.
export function setupCodeOverflow(root: HTMLDivElement) {
  const handleOver = (event: PointerEvent) => {
    if (!(event.target instanceof Element)) return
    const wrapper = event.target.closest('[data-component="markdown-code"]')

    if (!(wrapper instanceof HTMLElement)) return

    if (event.relatedTarget instanceof Node && wrapper.contains(event.relatedTarget)) return
    measureCodeOverflow([wrapper])
  }

  root.addEventListener("pointerover", handleOver)

  return () => root.removeEventListener("pointerover", handleOver)
}

export const codeButtons =
  '[data-slot="markdown-copy-button"], [data-slot="markdown-mermaid-maximize"], [data-slot="markdown-wrap-button"]'

export const codeHostSelector = `${codeButtons}, [data-component="markdown-code"]`

export function disposeCodeHosts(root: Element) {
  const hosts = [
    ...(root instanceof HTMLElement && root.matches(codeHostSelector) ? [root] : []),
    ...Array.from(root.querySelectorAll(codeHostSelector)).filter((el): el is HTMLElement => el instanceof HTMLElement),
  ]

  hosts.forEach((host) => {
    disposeCodeButton(host)
    overflowObserver?.unobserve(host)
    codeDrivers.get(host)?.dispatch({ type: "disposed" })
    codeDrivers.delete(host)
  })
}

export function disposeCodeButton(host: HTMLElement) {
  codeButtonState.get(host)?.dispose()
  codeButtonState.delete(host)
}

// Opens the diagram in a maximized view, where it zooms and pans. The click is handled by the Markdown root.
export function createDiagramButton(labels: CodeLabels) {
  const host = document.createElement("div")
  host.setAttribute("data-slot", "markdown-mermaid-maximize")

  const state: Partial<CodeButtonState> = {}

  const dispose = render(() => {
    const [labelState, setLabels] = createSignal(labels, { equals: false })
    state.setLabels = setLabels

    return (
      <Tooltip placement="top" value={labelState().maximize}>
        <IconButton
          type="button"
          size="normal"
          variant="ghost-muted"
          aria-label={labelState().maximize}
          aria-haspopup="dialog"
          icon={<Icon name="outline-maximize" />}
        />
      </Tooltip>
    )
  }, host)

  state.dispose = dispose
  // SAFETY: `render` runs its function synchronously, so the setter is assigned before this line.
  codeButtonState.set(host, state as CodeButtonState)

  return host
}

export function disposeRenderedMarkdown(root: Element) {
  const blocks = [
    ...(root instanceof HTMLDivElement && root.hasAttribute("data-markdown-block") ? [root] : []),
    ...Array.from(root.querySelectorAll<HTMLDivElement>("[data-markdown-block]")),
  ]

  blocks.forEach((block) => {
    renderedMarkdown.get(block)?.renderer.dispose()
    renderedMarkdown.delete(block)
    inlineCodeChecks.delete(block)
  })
}

export const shellLanguages = new Set(["bash", "sh", "shell", "zsh", "fish", "console", "terminal"])

export function codeKind(language: string | undefined) {
  const value = language?.toLowerCase()

  if (!value) return

  if (shellLanguages.has(value)) return "shell"
}

export function applyCodeMetadata(wrapper: HTMLElement, language: string | undefined) {
  if (language) wrapper.dataset.language = language
  else delete wrapper.dataset.language

  const kind = codeKind(language)

  if (kind) wrapper.dataset.codeKind = kind
  else delete wrapper.dataset.codeKind
}

export type CodePlugins = { blocks: MarkdownCodeBlocks; match: MarkdownCodeBlockMatch }

// The plugins and labels are the driver's input for mounting; the block's phase lives only in the machine's state.
export type CodeDriver = {
  plugins: CodePlugins | undefined
  labels: CodeLabels
  dispatch: (event: CodeDecorationEvent) => void
}

export const codeDrivers = new WeakMap<HTMLElement, CodeDriver>()

// Plugin content mounted into a block; `dispose` arrives once the plugin's render returns.
export type CodeContent = { host: HTMLElement; dispose?: () => void }

// Content for a block's language replaces its code only once the closing fence arrived, so it never receives half a
// block; until then, and when the content declines or fails, the block shows its code (or the built-in diagram).
// Blocks of other languages take the plain path and never get a driver.
export function decorateCode(
  wrapper: HTMLElement,
  code: HTMLElement,
  complete: boolean,
  plugins: CodePlugins | undefined,
  labels: CodeLabels,
) {
  const language = codeLanguage(wrapper.dataset.language)
  const existing = codeDrivers.get(wrapper)

  if (!existing && !plugins && language !== "mermaid") return
  const driver = existing ?? createCodeDriver(wrapper, labels)

  if (!existing) codeDrivers.set(wrapper, driver)
  driver.plugins = plugins
  driver.labels = labels
  driver.dispatch({ type: "sync", language, source: code.textContent ?? "", complete, match: plugins?.match })
}

// Matches the language the worker's parser puts in a block's class, so streamed and completed blocks agree.
export function codeLanguage(language: string | undefined) {
  return (language ?? "").toLowerCase().replace(/[^\w#+.-]/g, "")
}

export function createCodeDriver(wrapper: HTMLElement, labels: CodeLabels): CodeDriver {
  let state = INITIAL_CODE_DECORATION_STATE
  let actions: { host: HTMLElement; dispose: () => void } | undefined
  let content: CodeContent | undefined

  const dispatch = (event: CodeDecorationEvent) => {
    const previous = state
    const next = transitionCodeDecoration(state, event)

    if (next.state === previous) return
    state = next.state
    showCodeDecoration(wrapper, viewCodeDecoration(previous), viewCodeDecoration(state), driver.labels)
    next.effects.forEach(run)
  }

  const run = (effect: CodeDecorationEffect) => {
    if (effect.type === "clear-actions") {
      actions?.dispose()
      actions?.host.remove()
      actions = undefined

      return
    }

    if (effect.type === "clear-plugin") {
      content?.dispose?.()
      content?.host.remove()
      content = undefined

      return
    }

    if (effect.type === "render-mermaid") {
      void renderMermaidSvg(effect.input).then(
        (svg) => dispatch({ type: "mermaid.resolved", attempt: effect.attempt, svg }),
        () => dispatch({ type: "mermaid.failed", attempt: effect.attempt }),
      )

      return
    }

    const blocks = driver.plugins?.blocks

    if (effect.type === "mount-actions") {
      if (!blocks) return
      actions = createCodeActions(blocks, effect.block)
      wrapper.querySelector(':scope > [data-slot="markdown-code-toolbar"]')?.prepend(actions.host)

      return
    }

    const host = document.createElement("div")
    host.dataset.slot = "markdown-code-content"
    wrapper.appendChild(host)
    const mounted: CodeContent = { host }
    content = mounted
    const fallback = () => dispatch({ type: "plugin.failed", attempt: effect.attempt })
    const dispose = blocks?.render(host, effect.block, fallback)

    // The content already failed while it rendered.
    if (content !== mounted) return dispose?.()

    if (!dispose) return fallback()
    mounted.dispose = dispose
  }

  const driver: CodeDriver = { plugins: undefined, labels, dispatch }

  return driver
}

export function showCodeDecoration(
  wrapper: HTMLElement,
  previous: ReturnType<typeof viewCodeDecoration>,
  view: ReturnType<typeof viewCodeDecoration>,
  labels: CodeLabels,
) {
  if (view.pending) wrapper.dataset.mermaidPending = "true"
  else delete wrapper.dataset.mermaidPending

  if (view.svg !== undefined) wrapper.dataset.mermaidReady = "true"
  else delete wrapper.dataset.mermaidReady
  wrapper.toggleAttribute("data-code-content", view.content)
  const existing = wrapper.querySelector(':scope > [data-component="markdown-mermaid"]')

  if (!view.diagram) {
    existing?.remove()
    const button = wrapper.querySelector<HTMLElement>(':scope > [data-slot="markdown-mermaid-maximize"]')

    if (!button) return
    disposeCodeButton(button)

    return button.remove()
  }

  const diagram = existing ?? document.createElement("div")

  // The maximize button comes and goes with the diagram, and shows once it is drawn.
  if (!existing) {
    diagram.setAttribute("data-component", "markdown-mermaid")
    wrapper.append(diagram, createDiagramButton(labels))
  }

  if (!existing || view.svg !== previous.svg) diagram.innerHTML = view.svg ?? ""
}

export function createCodeActions(blocks: MarkdownCodeBlocks, block: MarkdownCodeBlock) {
  const host = document.createElement("div")
  host.setAttribute("data-slot", "markdown-code-actions")

  const dispose = render(
    () => (
      <For each={blocks.actions(block.language)}>
        {(action) => (
          <Tooltip placement="top" value={action.title}>
            <IconButton
              type="button"
              size="normal"
              variant="ghost-muted"
              aria-label={action.title}
              icon={<Icon name={action.icon} />}
              onClick={() => action.run(block)}
            />
          </Tooltip>
        )}
      </For>
    ),
    host,
  )

  return { host, dispose }
}

export function markCodeLinks(root: HTMLDivElement) {
  const codeNodes = Array.from(root.querySelectorAll(":not(pre) > code"))

  for (const code of codeNodes) {
    // Code inside a link already goes where the link does.
    if (code.closest("a")) continue
    const href = codeUrl(code.textContent ?? "")

    if (!href) continue

    const link = document.createElement("a")
    link.href = href
    link.className = "external-link"
    link.target = "_blank"
    link.rel = "noopener noreferrer"
    code.parentNode?.replaceChild(link, code)
    link.appendChild(code)
  }
}

// Tables scroll inside a rounded frame.
export function wrapTables(root: HTMLDivElement) {
  root.querySelectorAll("table").forEach((table) => {
    const wrapper = document.createElement("div")
    wrapper.dataset.component = "markdown-table"
    table.replaceWith(wrapper)
    wrapper.appendChild(table)
  })
}

export const publicFaviconHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

export const privateFaviconSuffix = /\.(?:alt|example|internal|invalid|local|localhost|onion|test|ts\.net)$/

export function markExternalLinkFavicons(root: HTMLDivElement) {
  root.querySelectorAll<HTMLAnchorElement>("a.external-link[href]").forEach((link) => {
    if (!link.textContent?.trim() || link.querySelector("img")) return

    if (!URL.canParse(link.href)) return
    const url = new URL(link.href)

    if (url.protocol !== "http:" && url.protocol !== "https:") return

    const favicon = document.createElement("span")
    favicon.className = "markdown-link-favicon"
    favicon.setAttribute("aria-hidden", "true")
    const host = url.hostname.toLowerCase()

    if (host === "github.com") favicon.dataset.github = ""
    else if (
      publicFaviconHost.test(host) &&
      !privateFaviconSuffix.test(host) &&
      host !== "home.arpa" &&
      !host.endsWith(".home.arpa")
    ) {
      const image = document.createElement("img")
      image.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.host)}&sz=32`
      favicon.style.setProperty("--markdown-link-favicon", `url("${image.src}")`)
      image.alt = ""
      image.setAttribute("data-markdown-favicon", "")
      image.width = 14
      image.height = 14
      image.decoding = "async"
      favicon.appendChild(image)
    }

    link.insertBefore(favicon, link.firstChild)
  })
}

// The globe stands in only until the favicon loads, then the favicon replaces it so a transparent one hides it.
export function showFavicon(image: HTMLImageElement) {
  image.dataset.loaded = ""
  image.parentElement?.setAttribute("data-loaded", "")
}

export function setupExternalLinkFavicons(root: HTMLDivElement) {
  const loaded = (event: Event) => {
    const image = event.target

    if (!(image instanceof HTMLImageElement) || !image.hasAttribute("data-markdown-favicon")) return

    if (image.naturalWidth > 0) showFavicon(image)
  }

  root.addEventListener("load", loaded, true)

  return () => root.removeEventListener("load", loaded, true)
}

// A path becomes a link once `localFileExists` says the file exists. A streaming block skips the check: its last code
// span may still be half written, and the block renders again once it completes.
export function markInlineCode(
  source: HTMLDivElement,
  target: HTMLDivElement,
  live: boolean,
  signal: AbortSignal,
  localFileExists?: MarkdownLocalFileExists,
) {
  const check: InlineCodeCheck = {}
  inlineCodeChecks.set(target, check)
  const checked = new Map<string, boolean | Promise<boolean>>()
  const pending: Promise<void>[] = []

  for (const code of source.querySelectorAll<HTMLElement>(":not(pre) > code")) {
    delete code.dataset.inlineCodeKind
    delete code.dataset.localMedia
    const text = (code.textContent ?? "").trim()
    const kind = inlineCodeKind(text)

    if (kind === "url") code.dataset.inlineCodeKind = kind

    // The host looks for the file itself, so media shows whether or not the path as written passes the link check.
    const media = live || code.closest("a") ? undefined : mediaMentionPath(text, kind)

    if (media) code.dataset.localMedia = media

    // Code inside a link already goes where the link does.
    if (kind !== "path" || live || !localFileExists || code.closest("a")) continue

    const previous = checked.get(text)

    if (previous !== undefined) {
      if (previous === true) code.dataset.inlineCodeKind = "path"

      continue
    }

    const exists = localFileExists(text)
    checked.set(text, exists)

    // Decorate the source before it is inserted or copied into a live Markdown renderer.
    if (exists === true || exists === false) {
      if (exists) code.dataset.inlineCodeKind = "path"

      continue
    }

    pending.push(
      exists
        .then((exists) => {
          if (!exists || signal.aborted || inlineCodeChecks.get(target) !== check) return
          target.querySelectorAll<HTMLElement>(":not(pre) > code").forEach((node) => {
            if (!node.closest("a") && (node.textContent ?? "").trim() === text) node.dataset.inlineCodeKind = "path"
          })
        })
        .catch(() => undefined),
    )
  }

  if (pending.length === 0) return

  check.pending = Promise.all(pending).then(() => {
    if (inlineCodeChecks.get(target) === check) inlineCodeChecks.delete(target)
  })

  return check.pending
}

export function localLinkTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return
  const link = target.closest("a[data-local-link]")

  if (link instanceof HTMLElement) return link.dataset.localLink
  // Bare inline paths such as `src/app.ts` open like links when the host can resolve them.
  const code = target.closest(':not(pre) > code[data-inline-code-kind="path"]')

  if (code instanceof HTMLElement && !code.closest("a")) return code.textContent?.trim() || undefined
}

export function setupLocalLinks(root: HTMLDivElement, open: () => OpenMarkdownLocalFile | undefined) {
  const handleClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return
    const path = localLinkTarget(event.target)

    if (!path) return
    const handler = open()

    if (!handler) return
    event.preventDefault()
    handler(path)
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.defaultPrevented) return

    if (!(event.target instanceof HTMLElement) || !event.target.matches("a[data-local-link]")) return
    const path = event.target.dataset.localLink
    const handler = open()

    if (!path || !handler) return
    event.preventDefault()
    handler(path)
  }

  root.addEventListener("click", handleClick)
  root.addEventListener("keydown", handleKeyDown)

  return () => {
    root.removeEventListener("click", handleClick)
    root.removeEventListener("keydown", handleKeyDown)
  }
}

// Each button owns its feedback, so a block replaced mid-feedback drops its reset timer with its host.
export function setupCodeCopy(root: HTMLDivElement) {
  const handleClick = (event: MouseEvent) => {
    const target = event.target

    if (!(target instanceof Element)) return

    const button = target.closest('[data-slot="markdown-copy-button"]')

    if (!(button instanceof HTMLElement)) return
    const code = button.closest('[data-component="markdown-code"]')?.querySelector("code")
    codeButtonState.get(button)?.copy?.(code?.textContent ?? "")
  }

  root.addEventListener("click", handleClick)

  return () => {
    root.removeEventListener("click", handleClick)
    disposeCodeHosts(root)
  }
}

// Selections that leave this message keep the browser's copy, since surrounding UI may hold hidden content.
export function copySelection(event: ClipboardEvent & { currentTarget: HTMLDivElement }) {
  const selection = window.getSelection()

  if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed) return
  const ranges = Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))

  if (!ranges.every((range) => event.currentTarget.contains(range.commonAncestorContainer))) return
  event.preventDefault()
  event.clipboardData.setData(
    "text/plain",
    sessionReferenceClipboardText(event.currentTarget, ranges) ?? selection.toString(),
  )
  event.clipboardData.setData(
    "text/html",
    `<meta charset="utf-8">${ranges.map((range) => markdownClipboardHtml(event.currentTarget, range)).join("")}`,
  )
}

export function initialResult(
  text: string,
  key: string | undefined,
  projection: Projection,
  owner: string,
  deferUntilReady: boolean | undefined,
): RenderResult {
  if (!text) return { text, blocks: [], ready: true }
  const base = key ?? checksum(text)

  if (base) {
    const blocks = projection.blocks.flatMap((block, index) => {
      if (block.mode === "code") return []
      const cacheKey = `${base}:${index}:${block.mode}`
      const cached = block.mode === "full" ? getReadyMarkdown(block, cacheKey) : getCachedMarkdown(cacheKey)

      if (cached?.raw !== block.raw) return []

      if (block.mode !== "full") touchCachedMarkdown(cacheKey, cached)

      return [{ key: `${owner}:${cacheKey}`, mode: block.mode, ...cached }]
    })

    if (blocks.length === projection.blocks.length) return { text, blocks, ready: true }
  }

  if (deferUntilReady) return { text, blocks: [], ready: false }

  return {
    text,
    ready: false,
    blocks: [
      {
        key: "initial",
        mode: "full",
        raw: text,
        hash: checksum(text) ?? "",
        html: fallback(text),
      },
    ],
  }
}

export function pendingProjection(text: string): Projection {
  return { text, blocks: text ? [{ raw: text, src: text, mode: "live" }] : [] }
}
