import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import electron from "electron"
import type { Protocol } from "devtools-protocol"
import { Schema } from "effect"
import { captureScale, cropPixels, FULL_PAGE_DEADLINE_MS, jpegFits, pngFits, undrawableMessage } from "./capture"
import { abortError, waitFor } from "./cdp"
import { CodedError } from "./errors"
import { agentKeyRefusal } from "./keys"
import { documentGeneration, frameStillCurrent, isNavigationPending } from "./page-machine"
import { selectDialogTarget } from "./dialog-machine"
import { agentFrame, agentFrames, excludedFrames, inputDocument, normalizeURL } from "./policy"
import type { PaneElement } from "./ipc"

import { Element, connectedFunction, detachedRef, noVisibleArea, KeyCodes, scaleRect } from "./chromium-helpers"
import type { BrowserPageCore } from "./chromium-core"

export function createBrowserDomOps(core: BrowserPageCore) {
  const {
    win,
    st,
    policy,
    view,
    contents,
    displayURL,
    withFrames,
    cdp,
    sessions,
    device,
    metrics,
    documents,
    sourceURLs,
    files,
    diagnostics,
    profiling,
    refs,
    picked,
    parents,
    contexts,
    extensionTargets,
    extensionFrames,
    state,
    prompts,
  } = core

  async function inspect(action: Browser.Action): Promise<Browser.Target> {
    // Most CDP queries cannot run while a JavaScript dialog blocks the renderer.
    if (action.type === "dialog")
      return selectDialogTarget(st.dialogGate, documentGeneration(st.documentState), state().url)

    const fileIDs =
      action.type === "heap.compare" ? [action.before, action.after] : "fileID" in action ? [action.fileID] : []

    if (fileIDs.length)
      return {
        resources: [...new Set(fileIDs.flatMap((id) => files.get(id).resources))].sort(),
        key: JSON.stringify(fileIDs),
      }

    if (action.type === "network.get") return { resources: [diagnostics.info(action.id).url], key: action.id }

    if (action.type === "trace.stop" || action.type === "cpu.stop")
      return profiling.target(action.type === "trace.stop" ? "trace" : "cpu")
    const tree = await frames()
    tree.forEach((frame) => documents.set(frame.id, frame.url))
    const selected = actionRefs(action).map(target)

    const frameIDs = selected.length
      ? selected.map((element) => element.frameID)
      : "frameID" in action && action.frameID
        ? [action.frameID]
        : []

    const urls: readonly string[] = await Promise.all(frameIDs.map(async (id) => (await agentFrameOf(id)).url))

    const capture = ["screenshot", "lighthouse", "trace.start", "cpu.start", "heap.snapshot"].includes(action.type)

    return {
      resources: [
        ...new Set(
          action.type === "navigate"
            ? [new URL(normalizeURL(action.url, policy)).href]
            : capture
              ? sourceURLs()
              : urls.length
                ? urls
                : [state().url],
        ),
      ].sort(),
      key: JSON.stringify([documentGeneration(st.documentState), st.revision, selected]),
    }
  }

  function actionRefs(action: Browser.Action) {
    if (action.type === "drag") return [action.from, action.to]

    if (action.type === "fill_form") return action.fields.map((field) => field.ref)

    return "ref" in action && action.ref ? [action.ref] : []
  }

  /** The element a ref names: one from this tab's newest snapshot, or one the user picked. */
  function lookup(ref: Browser.Ref) {
    const key = ref.replace(/^@/, "")

    return refs.get(key) ?? picked.get(key)
  }

  function target(ref: Browser.Ref): Element {
    const value = lookup(ref)

    if (!value)
      throw new CodedError(
        Browser.FailureCode.staleRef,
        "Element ref is stale or belongs to another tab. Call browser.snapshot({tabID}) and use a ref from the current document.",
      )

    return value
  }

  async function frames() {
    return agentFrames(await frameTrees()).map((frame) => ({
      ...frame,
      url: frame.parentID ? displayURL(frame.url) : state().url,
    }))
  }

  async function frameTrees() {
    const root = await cdp.send("Page.getFrameTree")

    const children = await Promise.all(
      Array.from(sessions, async ([id, sessionID]) => {
        const tree = await cdp.send("Page.getFrameTree", {}, sessionID).catch(() => undefined)

        return tree ? [{ parentID: parents.get(id) ?? root.frameTree.frame.id, tree: tree.frameTree }] : []
      }),
    )

    const excluded = await Promise.all(
      Array.from(extensionTargets.keys(), async (sessionID) => {
        const tree = await cdp.send("Page.getFrameTree", {}, sessionID).catch(() => undefined)

        return tree ? [tree.frameTree] : []
      }),
    )

    return {
      root: root.frameTree,
      children: children.flat(),
      extensions: excludedFrames(extensionFrames(), excluded.flat()),
    }
  }

  /** The frame an agent's frameID names; every operation that takes one resolves it here. */
  async function agentFrameOf(frameID: string) {
    const access = agentFrame(await frameTrees(), frameID)

    if (access.type !== "frame") throw new Error(access.message)

    return { ...access.frame, url: access.frame.parentID ? displayURL(access.frame.url) : state().url }
  }

  async function frameContext(frameID: string) {
    await agentFrameOf(frameID)
    const context = contexts.get(frameID)

    if (!context)
      throw new Error(
        "Frame context is unavailable. Call browser.frames({tabID}) and use a current frameID from this tab, or omit frameID to target the main frame.",
      )

    return context
  }

  /** Why the agent may not use these frames: one shows an extension's document, perhaps since the call began. */
  async function extensionFrameRefusal(frameIDs: readonly string[]) {
    if (!frameIDs.length) return undefined
    const trees = await frameTrees()

    return frameIDs.map((frameID) => agentFrame(trees, frameID)).find((access) => access.type !== "frame")?.message
  }

  /** The frames an action reaches: its frameID, or the frames of the element refs it names. */
  function actionFrames(action: Browser.Action) {
    const elements = actionRefs(action).flatMap((ref) => lookup(ref)?.frameID ?? [])

    return "frameID" in action && action.frameID ? [action.frameID, ...elements] : elements
  }

  async function call(element: Element, functionDeclaration: string, args: unknown[] = []) {
    const objectId = await resolve(element)

    try {
      const result = await cdp.send(
        "Runtime.callFunctionOn",
        {
          objectId,
          functionDeclaration: connectedFunction(functionDeclaration),
          arguments: args.map((value) => ({ value })),
          returnByValue: true,
          awaitPromise: true,
        },
        element.sessionID,
      )

      if (result.exceptionDetails?.exception?.description?.startsWith("Error: browser.detached_ref\n"))
        throw detachedRef()

      if (result.exceptionDetails)
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)

      // SAFETY: widens CDP's `any` value to unknown; every caller decodes or compares it.
      return result.result.value as unknown
    } finally {
      await cdp.send("Runtime.releaseObject", { objectId }, element.sessionID).catch(() => undefined)
    }
  }

  async function resolve(element: Element) {
    const object = await cdp.send("DOM.resolveNode", { backendNodeId: element.backendID }, element.sessionID)

    if (!object.object.objectId) throw detachedRef()

    return object.object.objectId
  }

  async function rect(element: Element, scroll = false, knownTree?: Awaited<ReturnType<typeof frames>>) {
    if (scroll) {
      await cdp.send("DOM.scrollIntoViewIfNeeded", { backendNodeId: element.backendID }, element.sessionID)
      // A one-DIP capture flushes scrolling even in a hidden tab. A resize can briefly replace the surface.
      await contents
        .capturePage({ x: 0, y: 0, width: 1, height: 1 }, { stayHidden: false, stayAwake: true })
        .catch(() => painted(element.sessionID))
    }

    const bounds = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite })

    const value = {
      ...Schema.decodeUnknownSync(bounds)(
        await call(
          element,
          "function() { const r = this.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; }",
        ),
      ),
    }

    const tree = knownTree ?? (await frames())
    let frame = tree.find((frame) => frame.id === element.frameID)

    while (frame?.parentID) {
      const parent = { frameID: frame.parentID, sessionID: sessionFor(frame.parentID, tree) }
      const owner = await cdp.send("DOM.getFrameOwner", { frameId: frame.id }, parent.sessionID)

      // A CSS transform on the iframe scales its content box; the child's own coordinates are unscaled.
      const box = Schema.decodeUnknownSync(
        Schema.Struct({ ...bounds.fields, scaleX: Schema.Finite, scaleY: Schema.Finite }),
      )(
        await call(
          { backendID: owner.backendNodeId, ...parent },
          "function() { const r = this.getBoundingClientRect(); const sx = this.offsetWidth ? r.width / this.offsetWidth : 1; const sy = this.offsetHeight ? r.height / this.offsetHeight : 1; return {x:r.x+this.clientLeft*sx,y:r.y+this.clientTop*sy,width:r.width,height:r.height,scaleX:sx,scaleY:sy}; }",
        ),
      )

      value.x = box.x + value.x * box.scaleX
      value.y = box.y + value.y * box.scaleY
      value.width *= box.scaleX
      value.height *= box.scaleY
      frame = tree.find((item) => item.id === frame?.parentID)
    }

    return value
  }

  // Same-process child frames have no CDP target of their own; the nearest ancestor with one owns them.
  function sessionFor(frameID: string, tree: { id: string; parentID?: string }[]) {
    let id: string | undefined = frameID

    while (id && !sessions.has(id)) id = tree.find((frame) => frame.id === id)?.parentID

    return id ? sessions.get(id) : undefined
  }

  async function captureFrame(action: Extract<Browser.Action, { type: "screenshot" }>, signal: AbortSignal) {
    // A resize between measuring and capturing would crop another layout; captures share the viewport writer's queue.
    return metrics.exclusive(() =>
      withFrames(
        view.getVisible() && win.isVisible() && !win.isMinimized(),
        signal,
        async (stop) => {
          if (isNavigationPending(st.documentState)) await waitFor(() => !isNavigationPending(st.documentState), stop)
          abortError(stop)

          // The restored address never opened (its preview failed, or its load was cancelled before it was issued): the
          // tab shows no document, so a redraw would pass a blank surface off as the page.
          if (st.documentState.status === "restoring")
            throw new Error(
              "This restored tab has not opened its page. Reload or navigate the tab, then take the screenshot again.",
            )
          const before = st.documentState
          const frame = await screenshot(action, stop)
          abortError(stop)

          if (!frameStillCurrent(before, st.documentState))
            throw new CodedError(
              Browser.FailureCode.documentChanged,
              "The document changed during capture. Check the tab and take a new screenshot.",
            )

          return frame
        },
        action.fullPage ? FULL_PAGE_DEADLINE_MS : undefined,
      ),
    )
  }

  // A fixed viewport is an emulated device scaled into the pane: CDP captures its own layout at the device's size, in
  // page DIPs, rather than the scaled surface.
  async function emulatedScreenshot(action: Extract<Browser.Action, { type: "screenshot" }>, signal: AbortSignal) {
    const format = action.format === "png" ? "png" : "jpeg"
    const element = action.ref ? await rect(target(action.ref), true) : undefined
    const layout = await cdp.send("Page.getLayoutMetrics")
    abortError(signal)
    const viewport = layout.cssVisualViewport

    const bounds = element
      ? { ...element, x: element.x + layout.cssLayoutViewport.pageX, y: element.y + layout.cssLayoutViewport.pageY }
      : action.fullPage
        ? layout.cssContentSize
        : { x: viewport.pageX, y: viewport.pageY, width: viewport.clientWidth, height: viewport.clientHeight }

    if (bounds.width <= 0 || bounds.height <= 0) throw new Error(noVisibleArea)
    const zoom = viewport.zoom ?? contents.getZoomFactor()
    const pixelRatio = zoom * electron.screen.getDisplayMatching(win.getBounds()).scaleFactor
    // A mobile page can initially zoom out to fit a 980 CSS px layout on a phone screen.
    const scale = Math.min(viewport.scale, (action.maxWidth ?? 2000) / (bounds.width * pixelRatio))

    if (bounds.width * bounds.height * (scale * pixelRatio) ** 2 > 16_000_000)
      throw new Error("Screenshot exceeds 16 megapixels; capture an element or use a smaller maxWidth.")

    const capture = await device.capture({
      format,
      quality: format === "png" ? undefined : (action.quality ?? 80),
      captureBeyondViewport: true,
      clip: { ...scaleRect(bounds, zoom), scale },
    })

    abortError(signal)

    return { format, data: Buffer.from(capture.data, "base64") }
  }

  async function screenshot(action: Extract<Browser.Action, { type: "screenshot" }>, signal: AbortSignal) {
    if (metrics.applied().viewport.mode === "fixed") return emulatedScreenshot(action, signal)

    if (!action.fullPage && !action.ref) return captureViewport(action, signal)

    const element = action.ref ? await rect(target(action.ref), true) : undefined
    const layout = await cdp.send("Page.getLayoutMetrics")
    abortError(signal)
    const viewport = layout.cssVisualViewport
    const onscreen = view.getVisible() && win.isVisible() && !win.isMinimized()

    if (action.fullPage) return beyondViewport(action, layout.cssContentSize)

    if (
      element &&
      onscreen &&
      (element.x < 0 ||
        element.y < 0 ||
        element.x + element.width > viewport.clientWidth ||
        element.y + element.height > viewport.clientHeight)
    )
      return beyondViewport(action, { ...element, x: element.x + viewport.pageX, y: element.y + viewport.pageY })

    // Crop the requested redraw to the element's visible part without changing the page's viewport.
    const clip = element && {
      x: Math.max(0, element.x),
      y: Math.max(0, element.y),
      width: Math.min(viewport.clientWidth, element.x + element.width) - Math.max(0, element.x),
      height: Math.min(viewport.clientHeight, element.y + element.height) - Math.max(0, element.y),
    }

    if (clip && (clip.width <= 0 || clip.height <= 0)) throw new Error(noVisibleArea)

    return captureViewport(action, signal, clip)
  }

  async function captureViewport(
    action: Extract<Browser.Action, { type: "screenshot" }>,
    signal: AbortSignal,
    clip?: Electron.Rectangle,
  ) {
    const viewWidth = view.getBounds().width
    const zoom = contents.getZoomFactor()
    const maxWidth = action.maxWidth ?? 2000
    const format = action.format === "png" ? "png" : "jpeg"
    // Request the final encoding when the viewport fits. Use a lossless intermediate for cropping or resizing.
    const encoding =
      !clip && viewWidth * electron.screen.getDisplayMatching(win.getNormalBounds()).scaleFactor <= maxWidth
        ? format
        : "png"

    const shot = await cdp.send("Page.captureScreenshot", {
      format: encoding,
      quality: encoding === "jpeg" ? (action.quality ?? 80) : undefined,
      fromSurface: true,
      captureBeyondViewport: false,
      optimizeForSpeed: true,
    })

    abortError(signal)
    const bytes = Buffer.from(shot.data, "base64")

    if (
      !clip &&
      encoding === format &&
      (format === "png" ? pngFits : jpegFits)(bytes, maxWidth, Browser.MAX_FILE_BYTES)
    )
      return { format, data: bytes }

    const viewportImage = electron.nativeImage.createFromBuffer(bytes)

    if (viewportImage.isEmpty()) throw new Error(undrawableMessage("stalled"))
    const area = clip && cropPixels(clip, viewportImage.getSize(), viewWidth, zoom)

    if (clip && !area) throw new Error(noVisibleArea)
    const image = area ? viewportImage.crop(area) : viewportImage

    if (image.isEmpty()) throw new Error(noVisibleArea)

    if (!clip && encoding === format && image.getSize().width <= maxWidth && bytes.length <= Browser.MAX_FILE_BYTES)
      return { format, data: bytes }

    const scaled = image.getSize().width > maxWidth ? image.resize({ width: maxWidth, quality: "good" }) : image

    // A rendered frame encodes only as PNG or JPEG, so WebP comes back as JPEG.
    return action.format === "png"
      ? { format: "png", data: scaled.toPNG() }
      : { format: "jpeg", data: scaled.toJPEG(action.quality ?? 80) }
  }

  async function beyondViewport(
    action: Extract<Browser.Action, { type: "screenshot" }>,
    bounds: { x: number; y: number; width: number; height: number },
  ) {
    const pixelRatio = contents.getZoomFactor() * electron.screen.getDisplayMatching(win.getNormalBounds()).scaleFactor
    const scale = captureScale(bounds, pixelRatio, action.maxWidth ?? 2000)
    const format = action.format ?? "jpeg"

    const capture = await cdp.send("Page.captureScreenshot", {
      format,
      quality: format === "png" ? undefined : (action.quality ?? 80),
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { ...bounds, scale },
    })

    return { format, data: Buffer.from(capture.data, "base64") }
  }

  async function point(element: Element) {
    return elementCenter(await rect(element, true))
  }

  async function elementCenter(box: PaneElement["rect"]) {
    if (!device.mobile()) return inputCenter(box)
    // Focusing a field can pan the visual viewport inside the layout viewport. CDP adds that offset on dispatch.
    const { cssVisualViewport } = await cdp.send("Page.getLayoutMetrics")

    return inputCenter({ ...box, x: box.x - cssVisualViewport.offsetX, y: box.y - cssVisualViewport.offsetY })
  }

  // Input.dispatch* applies page zoom itself. Its coordinates are relative to the full scaled view, even when panned.
  function inputCenter(box: PaneElement["rect"]) {
    const scale = metrics.applied().scale

    return { x: (box.x + box.width / 2) * scale, y: (box.y + box.height / 2) * scale }
  }

  // CDP can't condition a native input event on a hit test. Check the compositor's actual hit after scrolling,
  // and check again after resolving the node. Do not dispatch into a frame owner whose inner hit is unknown.
  function dispatchInput(origin: "agent" | "user", signal: AbortSignal) {
    return async (
      method: "Input.dispatchMouseEvent" | "Input.dispatchDragEvent" | "Input.dispatchKeyEvent" | "Input.insertText",
      params:
        | Protocol.Input.DispatchMouseEventRequest
        | Protocol.Input.DispatchDragEventRequest
        | Protocol.Input.DispatchKeyEventRequest
        | Protocol.Input.InsertTextRequest,
    ) => {
      if (origin === "user") return cdp.send(method, params)
      // Context-menu delivery can follow the CDP reply. A later user input, not the end of the command, re-arms it.
      st.nativeMenu = false

      if (process.platform === "linux" && "button" in params && params.button === "middle")
        throw new Error(
          "Middle-click can paste the system selection. Use fill/type to enter text and evaluate to read page text.",
        )
      const changed =
        "Input target changed or could not be verified. Take a fresh snapshot and use the page outside extension UI."

      // The user sees a still of the page under "Leave site?" or a sign-in, not the page the input would reach.
      if (prompts.covered())
        throw new Error(
          "The user is answering a prompt over this page. Wait for them, or use another tab; no input was sent.",
        )

      if ("x" in params) {
        const version = st.revision
        const trees = await frameTrees()
        const position = { x: Math.round(params.x), y: Math.round(params.y) }
        const hitTest = () => cdp.send("DOM.getNodeForLocation", { ...position, ignorePointerEventsNone: false })
        const hit = await hitTest()
        const access = agentFrame(trees, hit.frameId)

        if (access.type !== "frame") throw new Error(access.message)
        const sessionID = sessionFor(hit.frameId, agentFrames(trees))
        const { node } = await cdp.send("DOM.describeNode", { backendNodeId: hit.backendNodeId }, sessionID)

        if (/^(?:iframe|frame|object|embed)$/i.test(node.nodeName)) throw new Error(changed)
        const last = await hitTest()

        if (
          version !== st.revision ||
          last.backendNodeId !== hit.backendNodeId ||
          last.frameId !== hit.frameId ||
          extensionFrames().has(hit.frameId)
        )
          throw new Error(changed)

        if (!inputDocument(contents.mainFrame.url, contents.mainFrame.origin)) throw new Error(changed)
        abortError(signal)

        // Counted before it is sent and never taken back: a st.press that fails to arrive costs the person one st.press
        // read as the agent's, never the reverse.
        if ("type" in params && params.type === "mousePressed") st.agentPresses++

        return cdp.send(method, { ...params, ...position })
      }

      const focused = contents.focusedFrame

      if (!focused) throw new Error(changed)

      for (let frame: Electron.WebFrameMain | null = focused; frame; frame = frame.parent) {
        if (frame.detached || !inputDocument(frame.url, frame.origin)) throw new Error(changed)

        if (!frame.parent && frame.frameTreeNodeId !== contents.mainFrame.frameTreeNodeId) throw new Error(changed)
      }

      abortError(signal)

      return cdp.send(method, params)
    }
  }

  async function click(
    input: ReturnType<typeof dispatchInput>,
    element: Element,
    button: Protocol.Input.MouseButton = "left",
    count = 1,
    modifiers: readonly string[] = [],
  ) {
    const position = await point(element)
    const flags = modifiers.reduce((mask, key) => mask | ({ Alt: 1, Control: 2, Meta: 4, Shift: 8 }[key] ?? 0), 0)
    await input("Input.dispatchMouseEvent", { type: "mouseMoved", ...position, modifiers: flags })

    for (let clickCount = 1; clickCount <= count; clickCount++) {
      await input("Input.dispatchMouseEvent", {
        type: "mousePressed",
        ...position,
        button,
        clickCount,
        modifiers: flags,
      })
      await input("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...position,
        button,
        clickCount,
        modifiers: flags,
      })
    }
  }

  async function fill(input: ReturnType<typeof dispatchInput>, element: Element, value: string, signal: AbortSignal) {
    const kind = await call(
      element,
      "function() { if (this.disabled || this.readOnly) return; if (this instanceof HTMLTextAreaElement || this.isContentEditable) return 'text'; if (!(this instanceof HTMLInputElement)) return; if (['date','time','datetime-local','month','week'].includes(this.type)) return 'structured'; if (!['file','checkbox','radio','button','submit','reset','image','hidden','range','color'].includes(this.type)) return 'text'; }",
    )

    if (!kind)
      throw new Error(
        "Target is not an enabled editable text field. Take a fresh snapshot and choose a textbox; use browser.select for dropdowns, browser.check for checkboxes/radios, or browser.files.upload for file inputs.",
      )

    // Keyboard input cannot compose a date or time control's value; Chromium clears a malformed one.
    if (kind === "structured") {
      await call(
        element,
        "function(value) { const previous = this.value; this.focus(); this.value = value; if (this.value !== value) { this.value = previous; throw new Error('The ' + this.type + ' input rejected this value and keeps its previous one. Use its required format, for example 2026-09-07 for date, 14:45 for time, 2026-09-07T14:45 for datetime-local, 2026-09 for month, or 2026-W37 for week.'); } this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true})); }",
        [value],
      )

      return
    }

    await cdp.send("DOM.focus", { backendNodeId: element.backendID }, element.sessionID)
    // Focusing this field blurs the previous one; a validation dialog from that blur must stop here.
    abortError(signal)
    await key(input, process.platform === "darwin" ? "Meta+A" : "Control+A")
    await key(input, "Backspace")
    abortError(signal)
    await input("Input.insertText", { text: value })
  }

  async function select(element: Element, values: readonly string[]) {
    await call(
      element,
      `function(values) { if (!(this instanceof HTMLSelectElement) || this.disabled) throw new Error('Target is not an enabled HTML select. Take a fresh snapshot and choose an enabled dropdown ref.'); if (!this.multiple && values.length !== 1) throw new Error('This dropdown accepts exactly one value; pass a one-item values array.'); for (const value of values) if (!Array.from(this.options).some(option => option.value === value && !option.disabled)) throw new Error('Option value was not found or is disabled. Inspect option values with browser.evaluate before retrying browser.select; values are not visible labels.'); for (const option of this.options) option.selected = values.includes(option.value); this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true})); }`,
      [values],
    )
  }

  async function check(input: ReturnType<typeof dispatchInput>, element: Element, checked: boolean) {
    const current = await call(
      element,
      "function(checked) { if (!(this instanceof HTMLInputElement) || !['checkbox','radio'].includes(this.type) || this.disabled) throw new Error('Target is not an enabled checkbox or radio. Take a fresh snapshot and choose the correct ref.'); if (this.type === 'radio' && this.checked && !checked) throw new Error('A selected radio cannot be cleared by clicking it. Select a different radio in its group instead.'); return this.checked; }",
      [checked],
    )

    if (current !== checked) await click(input, element)

    if ((await call(element, "function() { return this.checked; }")) !== checked)
      throw new Error(
        "The page did not keep the requested checked state. Inspect the current snapshot and page validation before retrying; do not blindly toggle the control again.",
      )
  }

  async function key(input: ReturnType<typeof dispatchInput>, chord: string) {
    if (!chord)
      throw new Error(
        "A key is required. Use a named key such as Enter or ArrowDown, a single character, or a chord such as Control+A.",
      )
    const parts = (chord.endsWith("+") ? chord.slice(0, -1) : chord).split("+")
    const key = parts.pop() || "+"

    const modifiers = parts.reduce((mask, key) => {
      const bit = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }[key]

      if (!bit)
        throw new Error(
          `Unknown key modifier ${JSON.stringify(key)}. Supported modifiers are Alt, Control, Meta, and Shift; for example Control+A. Use Meta for macOS command shortcuts.`,
        )

      return mask | bit
    }, 0)

    const codes: KeyCodes = {
      Enter: 13,
      Tab: 9,
      Escape: 27,
      Backspace: 8,
      Delete: 46,
      ArrowUp: 38,
      ArrowDown: 40,
      ArrowLeft: 37,
      ArrowRight: 39,
      PageUp: 33,
      PageDown: 34,
      Home: 36,
      End: 35,
      Space: 32,
    }

    const code =
      codes[key] ??
      (key.length === 1
        ? key.toUpperCase().charCodeAt(0)
        : /^F([1-9]|1[0-2])$/.test(key)
          ? 111 + Number(key.slice(1))
          : undefined)

    const refusal = agentKeyRefusal(key, modifiers, code)

    if (refusal) throw new Error(refusal)

    if (code === undefined)
      throw new Error(
        `Unknown key ${JSON.stringify(key)}. Use Enter, Tab, Escape, Backspace, Delete, ArrowUp/Down/Left/Right, PageUp/Down, Home, End, Space, F1–F12, or one character. Use browser.fill for text.`,
      )
    // Named keys need their character data too: Enter submits forms and inserts newlines only with "\r".
    const text = key === "Enter" ? "\r" : key === "Space" ? " " : key.length === 1 ? key : undefined

    const event = { key: key === "Space" ? " " : key, windowsVirtualKeyCode: code, modifiers }
    const params = text !== undefined && !(modifiers & 6) ? { ...event, text } : event

    await input("Input.dispatchKeyEvent", { type: "keyDown", ...params })
    await input("Input.dispatchKeyEvent", { type: "keyUp", ...params })
  }

  async function painted(sessionID?: string) {
    await Promise.race([
      cdp
        .send(
          "Runtime.evaluate",
          {
            expression: "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
            awaitPromise: true,
          },
          sessionID,
        )
        .catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 150)),
    ])
  }

  return {
    inspect,
    actionRefs,
    lookup,
    target,
    frames,
    frameTrees,
    agentFrameOf,
    frameContext,
    extensionFrameRefusal,
    actionFrames,
    call,
    resolve,
    rect,
    sessionFor,
    captureFrame,
    emulatedScreenshot,
    screenshot,
    captureViewport,
    beyondViewport,
    point,
    elementCenter,
    inputCenter,
    dispatchInput,
    click,
    fill,
    select,
    check,
    key,
    painted,
  }
}

export type BrowserDomOps = ReturnType<typeof createBrowserDomOps>
