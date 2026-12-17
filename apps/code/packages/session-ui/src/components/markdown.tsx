import { useI18n } from "@mdevs/mai-ui/context/i18n"
import { abort } from "@mdevs/mai-util/abort"
import { checksum } from "@mdevs/mai-util/encode"
import {
  type ComponentProps,
  createComputed,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  createUniqueId,
  onCleanup,
  splitProps,
  untrack,
} from "solid-js"
import { isServer } from "solid-js/web"
import { canReusePendingBlock, completedProjection } from "./markdown-projection"
import type { Block, Projection } from "./markdown-stream"
import {
  disposeMarkdownProjection,
  disposeStreamingCode,
  MarkdownWorkerDisposedError,
  MarkdownWorkerSupersededError,
  MarkdownWorkerUnavailableError,
  projectMarkdown,
} from "./markdown-worker"
import { markdownBlockKey, type MarkdownToken } from "./markdown-worker-protocol"
import { shouldResetCodeTokens } from "./markdown-code-state"
import {
  getCachedMarkdown,
  enableMarkdownAppLinks,
  getReadyMarkdown,
  renderCachedMarkdown,
  touchCachedMarkdown,
} from "./markdown-cache"
import {
  createMarkdownPhaseState,
  DISPOSED_MARKDOWN_PHASE_EVENT,
  INLINE_PATH_CHECK_TIMEOUT_MS,
  markdownMode,
  markdownReady,
  transitionMarkdownPhase,
  type MarkdownPhaseEvent,
} from "./markdown-phase-machine"
import { createMarkdownRenderer } from "./markdown-solid"
import {
  useMarkdown,
  type MarkdownCodeBlockMatch,
  type ReadMarkdownImage,
  type MarkdownLocalFileExists,
} from "../context/markdown"
import { createMarkdownImages } from "./markdown-image"
import { mediaExperiment } from "../media/experiment"
import { useTurnShownMedia } from "../media/turn-shown"
import { mediaLabels } from "../media/labels"
import { createImagePreview } from "./image-preview"
import { createDiagramPreview } from "./diagram-preview"
import { setupFragmentLinks } from "./markdown-fragment-links"
import { markSessionLinks, setupSessionLinks } from "./markdown-session-links"

import {
  RenderedBlock,
  RenderResult,
  renderedCodeTokens,
  renderedMarkdown,
  inlineCodeChecks,
  fallback,
  CodeLabels,
  codeButtonState,
  appendCodeButtons,
  setupCodeOverflow,
  codeButtons,
  disposeCodeHosts,
  disposeRenderedMarkdown,
  applyCodeMetadata,
  CodePlugins,
  decorateCode,
  markCodeLinks,
  wrapTables,
  markExternalLinkFavicons,
  showFavicon,
  setupExternalLinkFavicons,
  markInlineCode,
  setupLocalLinks,
  setupCodeCopy,
  copySelection,
  initialResult,
  pendingProjection,
  code,
} from "./markdown-helpers"

export function Markdown(
  props: ComponentProps<"div"> & {
    text: string
    cacheKey?: string
    streaming?: boolean
    deferUntilReady?: boolean
    /** Show the media the text names in inline code, as the media experiment places it. Only a reply does. */
    media?: boolean
    class?: string
    classList?: Record<string, boolean>
  },
) {
  const [local, others] = splitProps(props, [
    "text",
    "cacheKey",
    "streaming",
    "deferUntilReady",
    "media",
    "class",
    "classList",
  ])

  const i18n = useI18n()
  const markdown = useMarkdown()
  const previewImages = createImagePreview()
  const previewDiagrams = createDiagramPreview()
  const wrapDefault = () => !!markdown?.codeWrap
  const [root, setRoot] = createSignal<HTMLDivElement>()
  const owner = createUniqueId()
  const lifetime = new AbortController()
  const activeCodeKeys = new Set<string>()
  const completedCode = new Map<string, Extract<RenderedBlock, { mode: "code" }>>()
  const settledMarkdown = new Map<string, Exclude<RenderedBlock, { mode: "code" }>>()
  let renderedBlocks: RenderedBlock[] = []
  let lastRender: { base: string | undefined; blocks: Block[]; rendered: RenderedBlock[] } | undefined
  let appliedLabels: CodeLabels | undefined
  // The code block languages the blocks were decorated for; false before the first run.
  let decoratedMatch: MarkdownCodeBlockMatch | undefined | false = false
  // Every streamed delta dispatches a rendered event, so the driver reuses its events and the machine returns the same
  // state when nothing changed.
  const [phase, setPhase] = createSignal(createMarkdownPhaseState(!!local.streaming))
  const mode = createMemo(() => markdownMode(phase()))
  const syncEvent = { type: "props.sync" as const, streaming: false }
  const renderedEvent = { type: "dom.rendered" as const, rendered: false, pendingChecks: 0, reused: false }
  let checkTimer: ReturnType<typeof setTimeout> | undefined

  const dispatchPhase = (event: MarkdownPhaseEvent, checks?: Promise<void>[]) => {
    const previous = untrack(phase)
    const next = transitionMarkdownPhase(previous, event)

    if (next === previous) return
    const started = next.status === "checking" && (previous.status !== "checking" || previous.attempt !== next.attempt)

    if (previous.status === "checking" && (next.status !== "checking" || started)) {
      clearTimeout(checkTimer)
      checkTimer = undefined
    }

    if (next.status === "disposed") {
      if (markdownMode(previous) !== "static") disposeMarkdownProjection(owner)

      return
    }

    setPhase(next)
    // The timeline observes this attribute, and toggling it to its current value records no mutation.
    untrack(root)?.toggleAttribute("data-markdown-ready", markdownReady(next))

    if (!started) return
    const attempt = next.attempt
    checkTimer = setTimeout(() => dispatchPhase({ type: "checks.timed-out", attempt }), INLINE_PATH_CHECK_TIMEOUT_MS)
    // Each check catches its own failure, so this always settles.
    void Promise.all(checks ?? []).then(() => dispatchPhase({ type: "checks.settled", attempt }))
  }

  // Runs before the resources below read the mode, so a stream that ends never projects with the old mode.
  createComputed(() => {
    syncEvent.streaming = !!local.streaming
    dispatchPhase(syncEvent)
  })

  const [projection] = createResource(
    () => {
      if (isServer || mode() === "static") return

      return { key: owner, text: local.text, live: mode() === "streaming" }
    },
    // A failed projection renders the text unprojected, so the block still settles and the next delta projects again.
    // The result names the mode it was projected for, so a settled render never uses the last live projection.
    (src) =>
      projectMarkdown(src.key, src.text, src.live)
        .catch((error) => {
          if (
            !(error instanceof MarkdownWorkerDisposedError) &&
            !(error instanceof MarkdownWorkerSupersededError) &&
            !(error instanceof MarkdownWorkerUnavailableError)
          )
            console.error("Markdown projection worker failed", error)

          return src.live ? pendingProjection(src.text) : completedProjection(src.text)
        })
        .then((value) => ({ text: value.text, blocks: value.blocks, live: src.live })),
    { initialValue: { text: "", blocks: [], live: true } },
  )

  const currentProjection = () => {
    if (mode() === "static") return completedProjection(local.text)
    const value = projection.latest

    if (value?.text === local.text) return value

    if (value?.text) return value

    return pendingProjection(local.text)
  }

  const initial = {
    ...initialResult(
      local.text,
      local.cacheKey,
      local.streaming ? pendingProjection(local.text) : completedProjection(local.text),
      owner,
      local.deferUntilReady,
    ),
    live: !!local.streaming,
  }

  const [html] = createResource(
    () => {
      if (isServer)
        return {
          text: local.text,
          key: local.cacheKey,
          mode: "static" as const,
          projection: pendingProjection(local.text),
        }

      if (mode() === "static")
        return { text: local.text, key: local.cacheKey, mode: mode(), projection: completedProjection(local.text) }
      const value = projection.latest

      if (value.text !== local.text || value.live !== (mode() === "streaming")) return

      return {
        text: local.text,
        key: local.cacheKey,
        mode: mode(),
        projection: value,
      }
    },
    (src): RenderResult | Promise<RenderResult> => {
      const live = src.mode === "streaming"

      if (isServer)
        return {
          text: src.text,
          ready: true,
          live,
          blocks: [
            {
              key: "server",
              mode: "full" as const,
              raw: src.text,
              hash: checksum(src.text) ?? "",
              html: fallback(src.text),
            },
          ],
        } satisfies RenderResult

      if (!src.text) return { text: src.text, blocks: [], ready: true, live } satisfies RenderResult

      if (src.mode === "static" && initial.ready && initial.text === src.text) return initial

      const base = src.key ?? (src.mode === "static" ? checksum(src.text) : undefined)

      const render = async (block: Block, index: number): Promise<RenderedBlock> => {
        const key = base ? `${base}:${index}:${block.mode}` : undefined
        const blockKey = markdownBlockKey(owner, src.key, index, block.mode)

        if (block.mode === "code") {
          const cached = completedCode.get(blockKey)

          if (block.complete && cached?.raw === block.raw) return cached
          const result = await code(block.src, block.language, blockKey, block.complete)

          const rendered = {
            key: blockKey,
            mode: block.mode,
            raw: block.raw,
            hash: String(block.raw.length),
            complete: !!block.complete,
            ...result,
          }

          if (block.complete) completedCode.set(blockKey, rendered)

          return rendered
        }

        if (block.mode === "full") {
          const settled = settledMarkdown.get(blockKey)

          if (settled && (settled.src ?? settled.raw) === block.src) {
            if (key) {
              const cached = getCachedMarkdown(key)

              if (cached) touchCachedMarkdown(key, cached)
            }

            return settled
          }
        }

        const ready = block.mode === "full" ? getReadyMarkdown(block, key) : undefined
        const entry = ready ?? (await renderCachedMarkdown(block, key, lifetime.signal))

        if (block.mode === "full") {
          const settled = {
            key: blockKey,
            mode: block.mode,
            ...entry,
          }

          settledMarkdown.set(blockKey, settled)

          return settled
        }

        return {
          key: blockKey,
          mode: block.mode,
          ...entry,
        }
      }

      // The worker keeps an unchanged block as the same object, so the block the last render made from it is reused.
      // Rendering every block of the answer again on each delta cost a promise and two key strings per block.
      const previous = lastRender?.base === base ? lastRender : undefined

      const queued = src.projection.blocks.map((block, index) =>
        previous?.blocks[index] === block ? previous.rendered[index]! : render(block, index),
      )

      return Promise.all(
        queued.flatMap((item, index) =>
          item instanceof Promise ? [item.then((block) => [index, block] as const)] : [],
        ),
      )
        .then((done) => {
          const resolved = new Map(done)
          const blocks = queued.map((item, index) => (item instanceof Promise ? resolved.get(index)! : item))
          lastRender = { base, blocks: src.projection.blocks, rendered: blocks }

          return { text: src.text, blocks, ready: true, live } satisfies RenderResult
        })
        .catch(
          () =>
            (lifetime.signal.aborted
              ? { text: src.text, blocks: [], ready: false, live }
              : {
                  text: src.text,
                  ready: true,
                  live,
                  blocks: [
                    {
                      key: base ?? "fallback",
                      mode: "full" as const,
                      raw: src.text,
                      hash: checksum(src.text) ?? "",
                      html: fallback(src.text),
                    },
                  ],
                }) satisfies RenderResult,
        )
    },
    { initialValue: initial },
  )

  let copyCleanup: (() => void) | undefined
  let overflowCleanup: (() => void) | undefined
  let linkCleanup: (() => void) | undefined
  let diagramCleanup: (() => void) | undefined
  let faviconCleanup: (() => void) | undefined
  let sessionLinkCleanup: (() => void) | undefined
  let fragmentLinkCleanup: (() => void) | undefined
  let readImage: ReadMarkdownImage | undefined
  let images: ReturnType<typeof createMarkdownImages> | undefined
  const shownMedia = useTurnShownMedia()

  createEffect(() => {
    const container = root()
    const result = html.latest ?? html()
    const projected = currentProjection()
    const content = local.text ? pendingBlocks(result, projected, local.cacheKey, owner, local.deferUntilReady) : []

    if (!container) return

    if (isServer) return

    if (readImage !== markdown?.readImage) {
      images?.dispose()
      readImage = markdown?.readImage
      images = readImage ? createMarkdownImages(readImage, previewImages) : undefined
    }

    // The media experiment decides whether, and where, the files a reply names show. A turn's gallery is not here.
    images?.configure({
      placement:
        !local.media || !mediaExperiment.enabled ? "none" : mediaExperiment.placement === "line" ? "line" : "end",
      limit: mediaExperiment.limit,
      gap: mediaExperiment.gap,
      loneHeight: mediaExperiment.loneHeight,
      skip: shownMedia?.tools(),
      scope: local.cacheKey,
      locale: i18n.locale(),
      labels: mediaLabels(i18n),
    })

    const codeBlocks = markdown?.codeBlocks
    const match = codeBlocks?.current()

    const plugins =
      codeBlocks && match && (match.render.size > 0 || match.actions.size > 0)
        ? { blocks: codeBlocks, match }
        : undefined

    const redecorate = decoratedMatch !== false && decoratedMatch !== match
    decoratedMatch = match
    renderedEvent.rendered = !!result?.ready && result.text === local.text && !!result.live === (mode() === "streaming")

    if (content.length === 0) {
      renderedEvent.reused = renderedBlocks.length === 0
      renderedBlocks = []
      disposeCodeHosts(container)
      disposeRenderedMarkdown(container)
      container.innerHTML = ""
      images?.update(container)
      renderedEvent.pendingChecks = 0
      dispatchPhase(renderedEvent)

      return
    }

    const labels = {
      copy: i18n.t("ui.message.copy"),
      copied: i18n.t("ui.message.copied"),
      maximize: i18n.t("ui.diagramPreview.open"),
      wrap: i18n.t("ui.message.wrapLines"),
      unwrap: i18n.t("ui.message.unwrapLines"),
    }

    const nextCodeKeys = new Set(content.filter((block) => block.mode === "code").map((block) => block.key))
    activeCodeKeys.forEach((key) => {
      if (!nextCodeKeys.has(key)) disposeCode(key)
    })
    activeCodeKeys.clear()
    nextCodeKeys.forEach((key) => activeCodeKeys.add(key))
    const sessionLinks = markdown?.sessionTitle
    const localFileExists = markdown?.localFileExists

    renderedEvent.reused = content.length === renderedBlocks.length

    const pending = content.flatMap((block, index) => {
      const current = container.children[index]
      const kept = renderedBlocks[index] === block && current instanceof HTMLDivElement

      if (!kept) renderedEvent.reused = false

      const check = kept
        ? inlineCodeChecks.get(current)?.pending
        : updateBlock(
            container,
            index,
            block,
            labels,
            wrapDefault,
            plugins,
            sessionLinks,
            lifetime.signal,
            markdown?.appLinks,
            localFileExists,
          )

      return check ? [check] : []
    })

    renderedBlocks = content

    // Blocks kept from earlier runs follow a plugin that starts or stops handling their language.
    if (redecorate)
      container.querySelectorAll<HTMLElement>('[data-component="markdown-code"]').forEach((wrapper) => {
        const code = wrapper.querySelector<HTMLElement>(":scope > pre > code")

        if (code)
          decorateCode(wrapper, code, wrapper.parentElement?.dataset.markdownComplete !== "false", plugins, labels)
      })

    if (sessionLinks) markSessionLinks(container, sessionLinks)

    while (container.children.length > content.length) {
      const child = container.lastElementChild

      if (!child) break
      disposeCodeHosts(child)
      disposeRenderedMarkdown(child)
      child.remove()
    }

    images?.update(container)
    previewImages(container)
    container.querySelectorAll<HTMLImageElement>("img[data-markdown-favicon]").forEach((image) => {
      if (image.complete && image.naturalWidth > 0) showFavicon(image)
    })

    // A button gets the labels of the run that creates it, so the others only need new ones when the language changes.
    // Relabelling every button on each streamed delta re-rendered each one's tooltip and icon button.
    if (
      appliedLabels?.copy !== labels.copy ||
      appliedLabels?.copied !== labels.copied ||
      appliedLabels?.maximize !== labels.maximize ||
      appliedLabels?.wrap !== labels.wrap ||
      appliedLabels?.unwrap !== labels.unwrap
    )
      container
        .querySelectorAll<HTMLElement>(codeButtons)
        .forEach((button) => codeButtonState.get(button)?.setLabels(labels))

    appliedLabels = labels

    if (!copyCleanup) copyCleanup = setupCodeCopy(container)

    if (!overflowCleanup) overflowCleanup = setupCodeOverflow(container)

    if (!linkCleanup) linkCleanup = setupLocalLinks(container, () => markdown?.openLocalFile)

    if (!diagramCleanup) diagramCleanup = previewDiagrams(container)

    if (!sessionLinkCleanup)
      sessionLinkCleanup = setupSessionLinks(
        container,
        () => markdown?.openSession,
        () => markdown?.sessionMenu,
      )

    if (!fragmentLinkCleanup) fragmentLinkCleanup = setupFragmentLinks(container)

    if (!faviconCleanup) faviconCleanup = setupExternalLinkFavicons(container)
    container.toggleAttribute("data-local-links", !!markdown?.openLocalFile)
    // Cold timelines already wait for Markdown readiness before measuring and revealing their content. Include
    // path classification so the first visible frame uses the final blue-link styling and padding.
    renderedEvent.pendingChecks = pending.length
    dispatchPhase(renderedEvent, pending)
  })

  onCleanup(() => {
    abort(lifetime)
    images?.dispose()

    if (copyCleanup) copyCleanup()

    if (overflowCleanup) overflowCleanup()

    if (linkCleanup) linkCleanup()

    if (diagramCleanup) diagramCleanup()

    if (sessionLinkCleanup) sessionLinkCleanup()

    if (fragmentLinkCleanup) fragmentLinkCleanup()

    if (faviconCleanup) faviconCleanup()
    const container = root()

    if (container) disposeRenderedMarkdown(container)

    dispatchPhase(DISPOSED_MARKDOWN_PHASE_EVENT)
    activeCodeKeys.forEach(disposeCode)
    completedCode.clear()
    settledMarkdown.clear()
    renderedBlocks = []
  })

  return (
    <div
      data-component="markdown"
      data-streaming={local.streaming ? "" : undefined}
      data-code-wrap={wrapDefault() ? "" : undefined}
      dir="auto"
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
      ref={setRoot}
      onCopy={copySelection}
      {...others}
    />
  )
}

function pendingBlocks(
  result: RenderResult | undefined,
  projection: Projection | undefined,
  cacheKey: string | undefined,
  owner: string,
  deferUntilReady: boolean | undefined,
) {
  if (!result) return []

  if (!projection || result.text === projection.text) return result.blocks

  if (deferUntilReady) return result.blocks
  const initial = result.blocks.length === 1 && result.blocks[0]?.key === "initial"

  return projection.blocks.map((block, index) => {
    const current = initial ? undefined : result.blocks[index]

    if (current && canReusePendingBlock(current, block)) return current
    const key = markdownBlockKey(owner, cacheKey, index, block.mode)

    if (block.mode !== "code")
      return { key, mode: block.mode, raw: block.raw, hash: String(block.raw.length), html: fallback(block.src) }

    const fallbackToken: MarkdownToken = [block.src, ""]

    return {
      key,
      mode: block.mode,
      raw: block.raw,
      hash: String(block.raw.length),
      language: block.language ?? "text",
      complete: !!block.complete,
      stable: [],
      generation: 0,
      unstable: [fallbackToken],
    }
  })
}

function disposeCode(key: string) {
  disposeStreamingCode(key)
}

function updateBlock(
  container: HTMLDivElement,
  index: number,
  block: RenderedBlock,
  labels: CodeLabels,
  wrapDefault: () => boolean,
  plugins: CodePlugins | undefined,
  sessionLinks: ((id: string) => string | undefined) | undefined,
  signal: AbortSignal,
  appLinks: boolean | undefined,
  localFileExists?: MarkdownLocalFileExists,
) {
  const current = container.children[index]

  if (block.mode === "code") {
    updateCodeBlock(container, current, block, labels, wrapDefault, plugins)

    return
  }

  const existing =
    current instanceof HTMLDivElement && current.dataset.markdownKey === block.key && !renderedCodeTokens.has(current)
      ? current
      : undefined

  if (existing?.dataset.markdownHash === block.hash) {
    // A block that finishes streaming keeps its DOM and the user's selection; only its file paths get checked now.
    if (existing.dataset.markdownMode === "live" && block.mode !== "live") {
      existing.dataset.markdownMode = block.mode

      return markInlineCode(existing, existing, false, signal, localFileExists)
    }

    return inlineCodeChecks.get(existing)?.pending
  }

  const next = existing ?? document.createElement("div")
  next.dataset.markdownBlock = ""
  next.dataset.markdownKey = block.key
  next.dataset.markdownHash = block.hash
  next.dataset.markdownMode = block.mode
  next.style.display = "contents"
  const rendered = renderedMarkdown.get(next)
  // Keep live renderers in control of their DOM, including after completion.
  const source = rendered || block.mode === "live" ? document.createElement("div") : next

  if (source === next) disposeCodeHosts(next)
  source.innerHTML = block.html

  if (appLinks) enableMarkdownAppLinks(source)
  const pending = markInlineCode(source, next, block.mode === "live", signal, localFileExists)
  markCodeLinks(source)
  wrapTables(source)

  if (sessionLinks) markSessionLinks(source, sessionLinks)
  markExternalLinkFavicons(source)

  if (rendered) {
    rendered.renderer.update(source, block.mode === "live", rendered.raw !== block.raw)
    rendered.raw = block.raw

    return pending
  }

  if (block.mode === "live") {
    next.replaceChildren()
    renderedMarkdown.set(next, {
      renderer: createMarkdownRenderer(next, source, true),
      raw: block.raw,
    })
  }

  if (block.mode !== "live") {
    next.querySelectorAll<HTMLElement>("pre > code").forEach((code) => {
      const pre = code.parentElement!
      const wrapper = document.createElement("div")
      wrapper.dataset.component = "markdown-code"
      applyCodeMetadata(
        wrapper,
        Array.from(code.classList)
          .find((name) => name.startsWith("language-"))
          ?.slice(9),
      )
      pre.replaceWith(wrapper)
      wrapper.appendChild(pre)
      appendCodeButtons(wrapper, labels, wrapDefault)
      decorateCode(wrapper, code, true, plugins, labels)
    })
  }

  if (existing) return pending

  if (!current) {
    container.appendChild(next)

    return pending
  }

  disposeCodeHosts(current)
  disposeRenderedMarkdown(current)
  current.replaceWith(next)

  return pending
}

function updateCodeBlock(
  container: HTMLDivElement,
  current: Element | undefined,
  block: Extract<RenderedBlock, { mode: "code" }>,
  labels: CodeLabels,
  wrapDefault: () => boolean,
  plugins: CodePlugins | undefined,
) {
  const existing =
    current instanceof HTMLDivElement && current.dataset.markdownKey === block.key && renderedCodeTokens.has(current)
      ? current
      : undefined

  const next = existing ?? document.createElement("div")
  next.dataset.markdownBlock = ""
  next.dataset.markdownKey = block.key
  next.dataset.markdownHash = block.hash
  next.dataset.markdownComplete = block.complete ? "true" : "false"
  next.style.display = "contents"

  const code = existing?.querySelector("code")

  if (code instanceof HTMLElement) {
    const wrapper = code.closest('[data-component="markdown-code"]')

    if (wrapper instanceof HTMLElement) applyCodeMetadata(wrapper, block.language)
    code.className = `language-${block.language}`
    const previous = renderedCodeTokens.get(next)

    const reset = shouldResetCodeTokens(previous, {
      language: block.language,
      generation: block.generation,
      stableCount: block.stable.length,
      raw: block.raw,
    })

    const stableCount = reset ? 0 : previous!.stableCount
    const tail = [...block.stable.slice(stableCount), ...block.unstable]
    const prior = reset ? [] : previous!.unstable
    const prefix = prior.findIndex((token, index) => !sameToken(token, tail[index]))
    const keep = stableCount + (prefix < 0 ? Math.min(prior.length, tail.length) : prefix)

    while (code.children.length > keep) code.lastElementChild?.remove()
    tail
      .slice(keep - stableCount)
      .map(createTokenSpan)
      .forEach((span) => code.appendChild(span))
    renderedCodeTokens.set(next, {
      language: block.language,
      generation: block.generation,
      stableCount: block.stable.length,
      unstable: block.unstable,
      raw: block.raw,
    })

    if (wrapper instanceof HTMLElement) decorateCode(wrapper, code, block.complete, plugins, labels)

    return
  }

  const wrapper = document.createElement("div")
  wrapper.setAttribute("data-component", "markdown-code")
  applyCodeMetadata(wrapper, block.language)
  const pre = document.createElement("pre")
  pre.className = "highlights"
  const codeElement = document.createElement("code")
  codeElement.className = `language-${block.language}`
  ;[...block.stable, ...block.unstable].map(createTokenSpan).forEach((span) => codeElement.appendChild(span))
  pre.appendChild(codeElement)
  wrapper.appendChild(pre)
  appendCodeButtons(wrapper, labels, wrapDefault)
  decorateCode(wrapper, codeElement, block.complete, plugins, labels)
  next.appendChild(wrapper)
  renderedCodeTokens.set(next, {
    language: block.language,
    generation: block.generation,
    stableCount: block.stable.length,
    unstable: block.unstable,
    raw: block.raw,
  })

  if (current) {
    disposeCodeHosts(current)
    disposeRenderedMarkdown(current)
    current.replaceWith(next)

    return
  }

  container.appendChild(next)
}

function sameToken(left: MarkdownToken, right: MarkdownToken | undefined) {
  return !!right && left[0] === right[0] && left[1] === right[1]
}

function createTokenSpan(token: MarkdownToken) {
  const span = document.createElement("span")
  span.setAttribute("style", token[1])
  span.textContent = token[0]

  return span
}
