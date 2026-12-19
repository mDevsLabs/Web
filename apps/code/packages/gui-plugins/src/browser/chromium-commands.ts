import { scheduler } from "node:timers/promises"
import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import electron from "electron"
import type { Protocol } from "devtools-protocol"
import { Schema } from "effect"
import { undrawable, undrawableMessage } from "./capture"
import { abortError, waitFor } from "./cdp"
import { type NavigationOutcome } from "./navigation-deadline"
import { CodedError, missingArtifact } from "./errors"
import { documentGeneration } from "./page-machine"
import { isPickerActive } from "./picker-machine"
import { selectDialog, selectOpenDialog } from "./dialog-machine"
import { agentRefusal, normalizeURL } from "./policy"
import { FileVerificationError } from "./file-verification"

import { connectedFunction, detachedRef, retainedOperations, leavable, pointerOperations } from "./chromium-helpers"
import type { BrowserPageCore } from "./chromium-core"
import type { BrowserDomOps } from "./chromium-dom"
import type { BrowserPickerOps } from "./chromium-picker"
import type { BrowserNavOps } from "./chromium-nav"

export function createBrowserCommandOps(
  core: BrowserPageCore,
  dom: BrowserDomOps,
  picker: BrowserPickerOps,
  nav: BrowserNavOps,
) {
  const {
    win,
    options,
    st,
    policy,
    contents,
    closed,
    cdp,
    sourceURLs,
    files,
    diagnostics,
    profiling,
    contexts,
    extensionFrames,
    state,
    dispatchDialog,
  } = core
  const {
    inspect,
    target,
    frames,
    agentFrameOf,
    frameContext,
    extensionFrameRefusal,
    actionFrames,
    call,
    resolve,
    rect,
    captureFrame,
    point,
    elementCenter,
    inputCenter,
    dispatchInput,
    click,
    fill,
    select,
    check,
    key,
  } = dom
  const { snapshot, dispatchPicker } = picker
  const { begin, load, reload, navigation } = nav

  async function perform(command: Browser.Command, signal: AbortSignal, origin: "agent" | "user", saved?: string) {
    if (origin === "user") return attempt(command, signal, origin, saved)

    // An error document has no inspectable frame. Report the artifact failure before querying Chromium.
    if (state().loadError === FileVerificationError.code && !leavable.includes(command.action.type))
      throw new FileVerificationError()

    if (state().loadError === "browser.artifact.missing" && !leavable.includes(command.action.type))
      throw missingArtifact()
    const refused = agentRefusal(command.action, mainDocument())

    if (refused) throw new Error(refused)
    const used = actionFrames(command.action)
    const framed = await extensionFrameRefusal(used)

    if (framed) throw new Error(framed)
    const result = await attempt(command, signal, origin, saved)
    // A redirect, or a navigation while it ran, may have brought an extension page in, in the tab or in a frame the
    // action used; its result stays here.
    const moved = agentRefusal({ type: "snapshot" }, mainDocument()) ?? (await extensionFrameRefusal(used))

    if (moved) throw new Error(moved)

    return result
  }

  function mainDocument() {
    return { url: contents.mainFrame.url, origin: contents.mainFrame.origin }
  }

  async function mainContext() {
    const context = contexts.get((await cdp.send("Page.getFrameTree")).frameTree.frame.id)

    if (!context)
      throw new CodedError(
        Browser.FailureCode.documentChanged,
        "The page's JavaScript context is unavailable; it may be loading. Wait for it with browser.wait({tabID}), then retry.",
      )

    return context
  }

  async function attempt(
    command: Browser.Command,
    signal: AbortSignal,
    origin: "agent" | "user",
    saved?: string,
  ): Promise<Browser.Result> {
    abortError(signal)

    if (isPickerActive(st.pickerState) && pointerOperations.includes(command.action.type))
      await dispatchPicker({ type: "pointer.command" })

    if (command.inspect) return { value: await inspect(command.action), files: [] }

    if (command.target && JSON.stringify(await inspect(command.action)) !== JSON.stringify(command.target))
      throw new Error(
        "Browser target changed while permission was pending. Take a fresh snapshot or listing and request the action again; it was not executed.",
      )

    if (
      command.generation !== undefined &&
      command.generation !== documentGeneration(st.documentState) &&
      !retainedOperations.includes(command.action.type)
    )
      throw new CodedError(
        Browser.FailureCode.documentChanged,
        "The document changed before this operation ran. Call browser.tabs.list({}) to check its current URL, then browser.snapshot({tabID}) for fresh refs. Reconsider the action before retrying on the new page.",
      )
    abortError(signal)

    return execute(command.action, command.files, signal, origin, command.target, saved)
  }

  async function execute(
    action: Browser.Action,
    transfers: readonly Browser.File[],
    signal: AbortSignal,
    origin: "agent" | "user",
    approved?: Browser.Target,
    saved?: string,
  ): Promise<Browser.Result> {
    const captureSources = sourceURLs()
    const transfer = (id: Browser.FileID) => files.transfer(id, approved?.resources)
    const input = dispatchInput(origin, signal)

    const result = <T>(value: T, attached: Browser.File[] = []): Browser.Result => {
      const json = Schema.decodeUnknownSync(Schema.Json)(value)

      if (JSON.stringify(json).length > 512_000)
        throw new Error(
          "Browser result exceeds 512000 JSON characters. Request fewer entries, reduce snapshot depth, or return only selected fields from the evaluation script. Repeating the same request will not reduce its output.",
        )

      return { value: json, files: attached }
    }

    switch (action.type) {
      case "navigate": {
        const url = normalizeURL(action.url, policy)
        const cancel = () => contents.stop()
        signal.addEventListener("abort", cancel, { once: true })

        let outcome: NavigationOutcome = "completed"

        try {
          outcome = await load(url, false, signal, origin === "user", options.navigationDeadlineMs)
        } finally {
          signal.removeEventListener("abort", cancel)
        }

        // The load event comes just before Chromium says the tab stopped loading; report the tab after that. When the
        // document already committed and subresources are still loading at the deadline, return the committed tab with
        // `loading: true` immediately so callers can use explicit `browser.wait` readiness checks.
        if (outcome === "completed")
          await waitFor(() => !contents.isLoading(), signal, 2_000).catch(() => abortError(signal))

        return result(state())
      }

      case "back":
      case "forward":
      case "reload":
      case "stop": {
        if (action.type === "back" || action.type === "forward") {
          const history = contents.navigationHistory
          const index = history.getActiveIndex() + (action.type === "back" ? -1 : 1)
          const entry = index >= 0 && index < history.length() && history.getEntryAtIndex(index)

          if (entry)
            await begin(signal)(
              entry.url,
              () => history.goToIndex(index),
              () => !closed() && contents.isLoading(),
            )
        }

        if (action.type === "reload" && (!saved || action.ignoreCache)) await reload(signal, action.ignoreCache)

        if (action.type === "stop") {
          navigation.cancel()
          contents.stop()
        }

        if (action.type !== "stop") await waitFor(() => !contents.isLoading(), signal, 30_000)

        // As the inventory reports the tab: an address kept for a load that was never issued stays its address.
        return result(state(true))
      }

      case "frames":
        return result({ tab: state(), frames: await frames() })
      case "snapshot":
      case "find":
        return result({ tab: state(), ...(await snapshot(action, signal)) })
      case "evaluate": {
        if (action.ref && action.frameID)
          throw new Error(
            "Pass either ref or frameID to browser.evaluate, not both. A ref already runs in its element's frame.",
          )
        const context = action.frameID ? await frameContext(action.frameID) : undefined
        // Pinned to the main frame's current document, so a navigation to an extension page meanwhile fails the call
        // instead of running the script there.
        const main = action.frameID || action.ref ? undefined : await mainContext()
        const element = action.ref ? target(action.ref) : undefined
        const objectId = element ? await resolve(element) : undefined

        // With a ref, the script is a function that receives the element as its argument and as `this`.
        const value = await (element && objectId
          ? cdp
              .send(
                "Runtime.callFunctionOn",
                {
                  objectId,
                  functionDeclaration: connectedFunction(action.script),
                  arguments: [{ objectId }],
                  awaitPromise: true,
                  returnByValue: true,
                },
                element.sessionID,
              )
              .finally(() => cdp.send("Runtime.releaseObject", { objectId }, element.sessionID).catch(() => undefined))
          : cdp.send(
              "Runtime.evaluate",
              {
                expression: action.script,
                contextId: (context ?? main)?.id,
                awaitPromise: true,
                returnByValue: true,
              },
              context?.sessionID,
            ))

        if (element && value.exceptionDetails?.exception?.description?.startsWith("Error: browser.detached_ref\n"))
          throw detachedRef()

        if (value.exceptionDetails)
          throw new Error(
            `Page JavaScript threw an exception. Check the script and ${action.ref ? "ref" : "frameID"}; inspect the page before repeating code with side effects. Details: ${(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text).slice(0, 800)}`,
          )
        abortError(signal)

        return result({ tab: state(), value: value.result.value ?? null })
      }

      case "click":
        await click(input, target(action.ref), action.button ?? "left", action.count ?? 1, action.modifiers)
        break
      case "hover":
        await input("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await point(target(action.ref))) })
        break
      case "drag": {
        const source = target(action.from)
        const destination = target(action.to)
        await point(destination)
        const from = await point(source)
        const box = await rect(destination)
        const to = await elementCenter(box)
        const html5 = await call(source, "function() { return this.draggable; }")
        let data: Protocol.Input.DragData | undefined

        const off = cdp.on("Input.dragIntercepted", (event) => {
          data = event.data
        })

        await cdp.send("Input.setInterceptDrags", { enabled: true })

        try {
          await input("Input.dispatchMouseEvent", { type: "mouseMoved", ...from })
          await input("Input.dispatchMouseEvent", {
            type: "mousePressed",
            ...from,
            button: "left",
            buttons: 1,
            clickCount: 1,
          })

          for (let i = 1; i <= 10; i++) {
            abortError(signal)
            await input("Input.dispatchMouseEvent", {
              type: "mouseMoved",
              x: from.x + ((to.x - from.x) * i) / 10,
              y: from.y + ((to.y - from.y) * i) / 10,
              button: "left",
              buttons: 1,
            })
          }

          if (html5) await waitFor(() => data !== undefined, signal, 2_000)

          if (data) {
            for (const type of ["dragEnter", "dragOver", "drop"] as const)
              await input("Input.dispatchDragEvent", { type, ...to, data })
          }
        } finally {
          off()
          await cdp.send("Input.setInterceptDrags", { enabled: false })
          await input("Input.dispatchMouseEvent", { type: "mouseReleased", ...to, button: "left", clickCount: 1 })
        }

        break
      }

      case "fill":
        await fill(input, target(action.ref), action.text, signal)
        break
      case "fill_form":
        for (const field of action.fields) {
          abortError(signal)

          if (field.type === "text") await fill(input, target(field.ref), field.value, signal)

          if (field.type === "select") await select(target(field.ref), field.values)

          if (field.type === "check") await check(input, target(field.ref), field.checked)
        }

        break
      case "select":
        await select(target(action.ref), action.values)
        break
      case "check":
        await check(input, target(action.ref), action.checked)
        break
      case "press":
        await key(input, action.key)
        break
      case "scroll": {
        const { cssVisualViewport } = await cdp.send("Page.getLayoutMetrics")
        await input("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          ...inputCenter({ x: 0, y: 0, width: cssVisualViewport.clientWidth, height: cssVisualViewport.clientHeight }),
          deltaX: action.deltaX ?? 0,
          deltaY: action.deltaY,
        })
        break
      }

      case "wait": {
        if (action.condition === "delay") {
          await scheduler.wait(action.timeoutMs ?? 0, { signal })
          break
        }

        if (action.condition === "url" && action.url === undefined)
          throw new Error("A URL wait requires a URL pattern.")

        if ((action.condition === "text" || action.condition === "textGone") && !action.text)
          throw new Error(
            'browser.wait requires non-empty text for condition "text" or "textGone". Use condition "load" without text to wait for loading.',
          )
        const frameID = action.frameID

        // The frame is checked once; its context is read on each poll, so one that turns into an extension's
        // document while this waits fails the wait.
        if (frameID) await agentFrameOf(frameID)
        // Whether a check failed; otherwise the wait ran out of time, which the server reports as met: false.
        const checks = { failed: false }

        const holds = async () => {
          if (action.condition === "load") return !contents.isLoading()
          // A navigation to an extension page while this waits ends it: the text would be that page's.
          const page = agentRefusal({ type: "wait" }, mainDocument())

          if (page) throw new Error(page)

          if (action.condition === "url") return Browser.matchesURL(state().url, action.url ?? "")
          const context = frameID ? contexts.get(frameID) : undefined

          if (frameID && (!context || extensionFrames().has(frameID))) {
            // Names an extension's document by what it is, when that is why the context went.
            await agentFrameOf(frameID)
            throw new Error(
              "Frame context is unavailable. Call browser.frames({tabID}) and use a frameID from this tab.",
            )
          }

          const value = await cdp.send(
            "Runtime.evaluate",
            {
              expression: `document.body?.innerText.includes(${JSON.stringify(action.text)}) ?? false`,
              returnByValue: true,
              contextId: context?.id,
            },
            context?.sessionID,
          )

          return Boolean(value.result.value) === (action.condition === "text")
        }

        await waitFor(
          () =>
            holds().catch((error: Error) => {
              checks.failed = true
              throw error
            }),
          signal,
          action.timeoutMs,
        ).catch((cause: Error) => {
          if (signal.aborted) throw cause
          const text = `browser.wait failed for condition ${JSON.stringify(action.condition)} (timeoutMs: ${action.timeoutMs ?? 10_000}). Inspect browser.snapshot({tabID}) and check text/frameID before retrying; timeoutMs can be increased up to 30000 for a genuinely slow page. Details: ${cause.message}`

          throw checks.failed ? new Error(text, { cause }) : new CodedError(Browser.FailureCode.unmet, text, { cause })
        })
        break
      }

      case "screenshot": {
        if (action.ref && action.fullPage)
          throw new Error(
            "Choose either ref for an element screenshot or fullPage:true for the whole page. Remove the other argument before retrying.",
          )

        const blocked = undrawable({
          platform: process.platform,
          minimized: win.isMinimized(),
          visible: win.isVisible(),
          appHidden: process.platform === "darwin" && electron.app.isHidden(),
        })

        if (blocked) throw new Error(undrawableMessage(blocked))
        const capture = await captureFrame(action, signal)

        const id = await files.save(`screenshot.${capture.format}`, `image/${capture.format}`, capture.data, [
          ...captureSources,
          ...sourceURLs(),
        ])

        return result({ tab: state() }, [await transfer(id)])
      }

      case "dialog": {
        if (action.action !== "get") {
          const open = selectOpenDialog(st.dialogGate)

          // The user may answer it in the pane first; then it is closed for the agent too.
          if (
            !open ||
            dispatchDialog({ type: "dialog.answering", revision: open.revision, by: "agent" }).answer !== "accepted"
          )
            throw new Error(
              'This tab has no JavaScript dialog to handle. browser.dialog({tabID,action:"get"}) returns null when none is open; continue without accepting or dismissing one.',
            )
          await cdp
            .send("Page.handleJavaScriptDialog", { accept: action.action === "accept", promptText: action.promptText })
            .catch((error: Error) => {
              dispatchDialog({ type: "dialog.answer-failed", revision: open.revision })
              throw error
            })
          dispatchDialog({ type: "dialog.handled", revision: open.revision, at: Date.now() })
        }

        return result({ tab: state(), dialog: selectDialog(st.dialogGate) })
      }

      case "files.upload":
      case "files.drop": {
        if (!transfers.length)
          throw new Error(
            "Upload command has no file bytes. Supply server-local paths to browser.files.upload/drop; do not call the desktop RPC directly with desktop paths. If paths were supplied, report a client/server transfer mismatch.",
          )

        const local = await Promise.all(
          transfers.map(async (file) => files.get(await files.save(file.name, file.mime, file.data)).path),
        )

        const element = target(action.ref)

        if (action.type === "files.upload")
          await cdp.send("DOM.setFileInputFiles", { files: local, backendNodeId: element.backendID }, element.sessionID)

        if (action.type === "files.drop") {
          const position = await point(element)

          for (const type of ["dragEnter", "dragOver", "drop"] as const)
            await input("Input.dispatchDragEvent", {
              type,
              ...position,
              data: { items: [], files: local, dragOperationsMask: 1 },
            })
        }

        break
      }

      case "files.list":
        return result({ tab: state(), files: files.list() })
      case "files.get":
        return result({ tab: state() }, [await transfer(action.fileID)])
      case "console":
        return result({ tab: state(), ...diagnostics.console(action) })
      case "network.list":
        return result({ tab: state(), ...diagnostics.list(action) })
      case "network.get":
        return result({ tab: state(), ...(await diagnostics.get(action)) })
      case "trace.start":
        await profiling.startTrace(action.durationMs)

        return result({ tab: state(), recording: true })
      case "trace.stop": {
        const value = await profiling.stopTrace()

        return result({ tab: state(), durationMs: value.durationMs, incomplete: value.incomplete }, [
          await transfer(value.id),
        ])
      }

      case "cpu.start":
        await profiling.startCpu()

        return result({ tab: state(), recording: true })
      case "cpu.stop": {
        const value = await profiling.stopCpu()

        return result({ tab: state(), durationMs: value.durationMs }, [await transfer(value.id)])
      }

      case "heap.snapshot":
        return result({ tab: state() }, [await transfer(await profiling.heap())])
      case "trace.analyze":
      case "cpu.analyze":
      case "heap.summary":
      case "heap.query":
      case "heap.object":
      case "heap.compare":
        return result({ tab: state(), ...(await profiling.analyze(action)) })
      case "lighthouse": {
        const { audit } = await import("./lighthouse")
        const report = await audit(contents, files, cdp, captureSources)

        return result(
          { tab: state(), scores: report.scores, failures: report.failures },
          await Promise.all(report.files.map(transfer)),
        )
      }

      default:
        throw new Error(
          "This operation was routed to a page instead of the tab manager. Report a desktop/plugin routing mismatch; changing tab IDs or repeating the operation will not fix it.",
        )
    }

    abortError(signal)

    return result(state())
  }

  return {
    perform,
    mainDocument,
    mainContext,
    attempt,
    execute,
  }
}

export type BrowserCommandOps = ReturnType<typeof createBrowserCommandOps>
