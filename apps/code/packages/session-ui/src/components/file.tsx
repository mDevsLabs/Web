import { sampledChecksum } from "@mdevs/mai-util/encode"
import {
  areOptionsEqual,
  File as PierreFile,
  type FileDiffOptions,
  FileDiff,
  type SelectedLineRange,
  VirtualizedFile,
  VirtualizedFileDiff,
} from "@pierre/diffs"
import { createMediaQuery } from "@solid-primitives/media"
import { ComponentProps, createEffect, createMemo, on, onCleanup, Show, splitProps } from "solid-js"
import { createDefaultOptions, styleVariables } from "../pierre"
import { markCommentedDiffLines, markCommentedFileLines } from "../pierre/commented-lines"
import { fixDiffSelection } from "../pierre/diff-selection"
import { findCodeSelectionSide, findDiffLineNumber, findFileLineNumber } from "../pierre/file-selection"
import { diffExpectsRows, readPoolState, type ViewerTarget } from "../pierre/render-machine"
import { virtualizeLineThreshold, virtualMetrics } from "../pierre/virtualizer"
import { getWorkerPool } from "../pierre/worker"
import { FileCommentSelection } from "./file-comment-selection"
import { FileMedia } from "./file-media"
import { FileSearchBar } from "./file-search"

import {
  codeMetrics,
  TextFileProps,
  DiffFileProps,
  FileProps,
  textKeys,
  diffKeys,
  useFileViewer,
  Viewer,
  useSearchHandle,
  ViewerRender,
  useViewerRender,
  createLocalVirtualStrategy,
  createSharedVirtualStrategy,
  parseLine,
  diffMouseSide,
  diffSelectionSide,
} from "./file-viewer-hooks"
export type {
  FileSearchHandle,
  FileSearchControl,
  TextFileProps,
  DiffFileProps,
  FileProps,
} from "./file-viewer-hooks"

function ViewerShell(props: {
  mode: "text" | "diff"
  viewer: ReturnType<typeof useFileViewer>
  class: string | undefined
  classList: ComponentProps<"div">["classList"] | undefined
  onCommentSelection: ((range: SelectedLineRange) => void) | undefined
}) {
  return (
    <div
      data-component="file"
      data-mode={props.mode}
      dir="ltr"
      style={styleVariables}
      class="relative select-text"
      classList={{
        ...props.classList,
        [props.class ?? ""]: !!props.class,
      }}
      ref={(el) => (props.viewer.wrapper = el)}
      tabIndex={-1}
      onPointerDown={props.viewer.find.onPointerDown}
      onFocus={props.viewer.find.onFocus}
    >
      <Show when={props.viewer.find.open()}>
        <FileSearchBar
          pos={props.viewer.find.pos()}
          query={props.viewer.find.query()}
          count={props.viewer.find.count()}
          index={props.viewer.find.index()}
          setInput={props.viewer.find.setInput}
          onInput={props.viewer.find.setQuery}
          onKeyDown={props.viewer.find.onInputKeyDown}
          onClose={props.viewer.find.close}
          onPrev={() => props.viewer.find.next(-1)}
          onNext={() => props.viewer.find.next(1)}
        />
      </Show>
      <div ref={(el) => (props.viewer.container = el)} />
      <div ref={(el) => (props.viewer.overlay = el)} class="pointer-events-none absolute inset-0 z-0" />
      <Show when={props.onCommentSelection}>
        {(onComment) => (
          <FileCommentSelection
            wrapper={props.viewer.wrapper}
            sample={props.viewer.sampleTextSelection}
            onComment={(range) => onComment()(range)}
          />
        )}
      </Show>
    </div>
  )
}

// ---------------------------------------------------------------------------
// TextViewer
// ---------------------------------------------------------------------------

function TextViewer<T>(props: TextFileProps<T>) {
  let viewer!: Viewer
  let render!: ViewerRender<PierreFile<T> | VirtualizedFile<T>>

  const [local, others] = splitProps(props, textKeys)

  const lineCount = () => {
    const value = local.file.contents
    const total = value.split("\n").length - (value.endsWith("\n") ? 1 : 0)

    return Math.max(1, total)
  }

  const virtual = createMemo(() => lineCount() > virtualizeLineThreshold)

  const virtuals = createLocalVirtualStrategy(() => viewer.wrapper, virtual)

  // Rows that are not drawn yet cannot show a range; the machine keeps it and the ready callback applies it again.
  const applySelection = (range: SelectedLineRange | null) => {
    const current = render.instance()

    if (!current) return

    if (virtual()) return current.setSelectedLines(range)

    const root = viewer.getRoot()

    if (!root) return

    const total = lineCount()

    if (root.querySelectorAll("[data-line]").length < total) return

    if (!range) return current.setSelectedLines(null)

    const start = Math.min(range.start, range.end)
    const end = Math.max(range.start, range.end)

    if (start < 1 || end > total) return current.setSelectedLines(null)

    if (!root.querySelector(`[data-line="${start}"]`) || !root.querySelector(`[data-line="${end}"]`))
      return current.setSelectedLines(null)

    const normalized = (() => {
      if (range.endSide != null) return { start: range.start, end: range.end }

      if (range.side !== "deletions") return range

      if (root.querySelector("[data-deletions]") != null) return range

      return { start: range.start, end: range.end }
    })()

    current.setSelectedLines(normalized)
  }

  viewer = useFileViewer({
    enableLineSelection: () => props.enableLineSelection === true,
    selectedLines: () => local.selectedLines,
    callbacks: local,
    lineForElement: parseLine,
    lineForNode: findFileLineNumber,
    sideForNode: findCodeSelectionSide,
    applySelection,
  })

  const options = createMemo(() => ({
    ...createDefaultOptions<T>("unified"),
    ...others,
    ...viewer.lineCallbacks,
  }))

  useSearchHandle({
    search: () => local.search,
    find: viewer.find,
  })

  // Cleanups run in reverse, so the instance is cleaned up before the virtualizer it uses.
  onCleanup(() => virtuals.cleanup())

  // An instance keeps the virtualizer and pool it was built with; options and contents update in place.
  render = useViewerRender({
    viewer,
    options,
    request: () => {
      const workerPool = getWorkerPool()

      return {
        spec: {
          virtualizer: virtuals.get(),
          workerPool,
          hunkSeparators: undefined,
          target: { kind: "text", file: local.file },
        },
        pool: readPoolState(workerPool),
        settleFrames: 0,
        preserveHeight: false,
        expectsRows: true,
      }
    },
    create: (spec, opts) =>
      spec.virtualizer
        ? new VirtualizedFile<T>(opts, spec.virtualizer, codeMetrics, spec.workerPool)
        : new PierreFile<T>(opts, spec.workerPool),
    update: (instance, opts) => {
      const forceRender = !areOptionsEqual(instance.options, opts)
      instance.setOptions(opts)

      return forceRender
    },
    draw: (instance, spec, forceRender) => {
      if (spec.target.kind !== "text") return
      instance.render({ file: spec.target.file, forceRender, lineAnnotations: [], containerWrapper: viewer.container })
    },
    isReady: (root) => {
      if (virtual()) return root.querySelector("[data-line]") != null

      return root.querySelectorAll("[data-line]").length >= lineCount()
    },
    annotations: () => local.annotations ?? [],
    applyAnnotations: (instance) => {
      instance.setLineAnnotations(local.annotations ?? [])
      instance.rerender()
    },
    commentedLines: () => local.commentedLines ?? [],
    markCommented: markCommentedFileLines,
    onRendered: () => local.onRendered?.(),
  })

  return (
    <ViewerShell
      mode="text"
      viewer={viewer}
      class={local.class}
      classList={local.classList}
      onCommentSelection={local.onCommentSelection}
    />
  )
}

// ---------------------------------------------------------------------------
// DiffViewer
// ---------------------------------------------------------------------------

function DiffViewer<T>(props: DiffFileProps<T>) {
  let viewer!: Viewer
  let render!: ViewerRender<FileDiff<T>>

  const [local, others] = splitProps(props, diffKeys)

  const compact = createMediaQuery("(max-width: 640px)")

  // Rows outside a virtualized window are not in the DOM yet; keep the range so Pierre applies it when they render.
  const fixSelection = (range: SelectedLineRange | null) => {
    const fixed = fixDiffSelection(viewer.getRoot(), range)

    return fixed === null && render.instance() instanceof VirtualizedFileDiff ? range : fixed
  }

  const applySelection = (range: SelectedLineRange | null) => {
    const active = render.instance()

    if (!active) return
    const fixed = fixSelection(range)

    if (fixed !== undefined) active.setSelectedLines(fixed)
  }

  viewer = useFileViewer({
    enableLineSelection: () => props.enableLineSelection === true,
    selectedLines: () => local.selectedLines,
    callbacks: local,
    lineForElement: findDiffLineNumber,
    sideForElement: diffMouseSide,
    lineForNode: findDiffLineNumber,
    sideForNode: diffSelectionSide,
    applySelection,
    normalize: fixSelection,
  })

  const virtuals = createSharedVirtualStrategy(
    () => viewer.container,
    () => local.virtualize !== false,
  )

  const large = createMemo(() => {
    if (local.fileDiff) {
      const before = local.fileDiff.deletionLines.join("")
      const after = local.fileDiff.additionLines.join("")

      return Math.max(before.length, after.length) > 500_000
    }

    const before = local.before?.contents ?? ""
    const after = local.after?.contents ?? ""

    return Math.max(before.length, after.length) > 500_000
  })

  const largeOptions = {
    lineDiffType: "none",
    maxLineDiffLength: 0,
    tokenizeMaxLineLength: 1,
  } satisfies Pick<FileDiffOptions<T, undefined>, "lineDiffType" | "maxLineDiffLength" | "tokenizeMaxLineLength">

  const options = createMemo<FileDiffOptions<T, undefined>>(() => {
    const base = {
      ...createDefaultOptions(props.diffStyle),
      ...others,
      ...viewer.lineCallbacks,
    }

    const perf = large() ? { ...base, ...largeOptions } : base

    if (!compact()) return perf

    return { ...perf, disableLineNumbers: props.disableLineNumbers ?? true }
  })

  useSearchHandle({
    search: () => local.search,
    find: viewer.find,
  })

  const cacheKey = (contents: string) =>
    large() ? sampledChecksum(contents) : sampledChecksum(contents, contents.length)

  const target = (): ViewerTarget => {
    if (local.fileDiff) return { kind: "diff-patch", fileDiff: local.fileDiff }

    if (!local.before || !local.after) return { kind: "diff-empty" }

    return {
      kind: "diff-files",
      before: { ...local.before, cacheKey: cacheKey(local.before.contents) },
      after: { ...local.after, cacheKey: cacheKey(local.after.contents) },
    }
  }

  // Cleanups run in reverse, so the instance is cleaned up before it releases the shared virtualizer.
  onCleanup(() => virtuals.cleanup())

  // Pierre beta virtualized instances retain their first diff target and resolve separator metrics at construction.
  // Plain timeline diffs keep the instance as content streams; virtualized viewers reset only when that is unsafe.
  render = useViewerRender({
    viewer,
    options,
    request: () => {
      // Worker render options override per-viewer options, including the large-file fallback.
      const workerPool = getWorkerPool(large() ? "none" : "word-line")
      const virtualizer = virtuals.get()
      const next = target()

      return {
        spec: {
          virtualizer,
          workerPool,
          hunkSeparators: virtualizer ? options().hunkSeparators : undefined,
          target: next,
        },
        pool: readPoolState(workerPool),
        settleFrames: 1,
        preserveHeight: true,
        expectsRows: diffExpectsRows(next, options().expandUnchanged),
      }
    },
    create: (spec, opts) =>
      spec.virtualizer
        ? new VirtualizedFileDiff<T>(opts, spec.virtualizer, virtualMetrics, spec.workerPool)
        : new FileDiff<T>(opts, spec.workerPool),
    update: (instance, opts) => {
      const forceRender = !areOptionsEqual(instance.options, opts)
      instance.setOptions(opts)

      return forceRender
    },
    draw: (instance, spec, forceRender) => {
      if (spec.target.kind === "diff-patch") {
        instance.render({
          fileDiff: spec.target.fileDiff,
          forceRender,
          lineAnnotations: [],
          containerWrapper: viewer.container,
        })

        return
      }

      if (spec.target.kind !== "diff-files") return

      instance.render({
        oldFile: spec.target.before,
        newFile: spec.target.after,
        forceRender,
        lineAnnotations: [],
        containerWrapper: viewer.container,
      })
    },
    isReady: (root) => root.querySelector("[data-line]") != null,
    annotations: () => local.annotations ?? [],
    applyAnnotations: (instance) => {
      instance.setLineAnnotations(local.annotations ?? [])
      instance.rerender()
    },
    commentedLines: () => local.commentedLines ?? [],
    markCommented: markCommentedDiffLines,
    // A virtualized diff only renders rows near the viewport, so jumping to a selection must scroll it into range.
    reveal: (instance, spec, range) => {
      const virtualizer = spec.virtualizer

      if (!(instance instanceof VirtualizedFileDiff) || !virtualizer) return true

      const position = instance.getLinePosition(Math.min(range.start, range.end), range.side)
      const root = virtualizer.getRoot()

      // Keep the request until the diff has a layout to measure; the next ready draw retries it.
      if (!position || !root) return false

      const top = virtualizer.getOffsetInScrollContainer(viewer.container) + position.top
      const scrollTop = virtualizer.getScrollTop()
      const height = root instanceof Document ? window.innerHeight : root.clientHeight

      if (top < scrollTop || top + position.height > scrollTop + height) virtualizer.scrollTo({ top: top - height / 2 })

      return true
    },
    onRendered: () => local.onRendered?.(),
  })

  createEffect(
    on(
      () => local.selectedLines,
      (range) => render.requestReveal(range ?? undefined),
    ),
  )

  return (
    <ViewerShell
      mode="diff"
      viewer={viewer}
      class={local.class}
      classList={local.classList}
      onCommentSelection={local.onCommentSelection}
    />
  )
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function File<T>(props: FileProps<T>) {
  if (props.mode === "text") {
    return <FileMedia media={props.media} fallback={() => TextViewer(props)} />
  }

  return <FileMedia media={props.media} fallback={() => DiffViewer(props)} />
}
