import { accessibilitySnapshot } from "./snapshot"
import { describeField, Field, readableField } from "./field-value"
import { Browser } from "@mdevs/mai-plugin-browser/rpc"
import { Schema } from "effect"
import { abortError } from "./cdp"
import { CodedError } from "./errors"
import { documentGeneration } from "./page-machine"
import {
  pickerAttempt,
  PICKER_TIMEOUT_MS,
  transitionPicker,
  type PickerEffect,
  type PickerEvent,
} from "./picker-machine"

import { Element, inspectHighlight, pickedHighlight, inspectOff, scaleRect } from "./chromium-helpers"
import type { BrowserPageCore } from "./chromium-core"
import type { BrowserDomOps } from "./chromium-dom"

export function createBrowserPickerOps(core: BrowserPageCore, dom: BrowserDomOps) {
  const { options, st, contents, focusHost, cdp, sessions, metrics, refs, picked } = core
  const { target, frames, agentFrameOf, call, rect, sessionFor, painted } = dom

  async function snapshot(action: Extract<Browser.Action, { type: "snapshot" | "find" }>, signal: AbortSignal) {
    const generation = documentGeneration(st.documentState)
    const tree = await frames()
    const selected = action.type === "snapshot" && action.ref ? target(action.ref) : undefined
    const named = selected?.frameID ?? action.frameID
    const frameID = named ? (await agentFrameOf(named)).id : tree[0]?.id

    if (!frameID)
      throw new Error(
        "Frame is unavailable. Call browser.frames({tabID}) and use a current frameID from this tab; omit frameID for the main frame.",
      )
    const sessionID = sessionFor(frameID, tree)
    const ax = await cdp.send("Accessibility.getFullAXTree", { frameId: frameID }, sessionID)
    abortError(signal)

    const byNode = (source: Map<string, Element>) =>
      new Map(
        Array.from(source)
          .filter(([, element]) => element.frameID === frameID && element.sessionID === sessionID)
          .map(([ref, element]) => [element.backendID, ref]),
      )

    const snapshot = await accessibilitySnapshot(ax.nodes, {
      root: selected?.backendID,
      depth: action.type === "snapshot" ? action.depth : undefined,
      text: action.type === "find" ? action.text : undefined,
      interactive: action.interactive,
      maxLines: action.maxLines,
      maxChars: action.maxChars,
      signal,
      previous: refs.previous(frameID, sessionID),
      picked: byNode(picked),
      ref: options.shared.ref,
      // AX does not distinguish password textboxes. Fail closed if the backing field is gone or sensitive.
      readableValue: async (backendID, name) => {
        abortError(signal)
        const field = await call({ backendID, frameID, sessionID }, describeField).catch(() => undefined)

        return Schema.is(Field)(field) && readableField(field, name)
      },
      box:
        action.type === "snapshot" && action.boxes
          ? async (backendID) => {
              abortError(signal)
              const box = await rect({ backendID, frameID, sessionID }, false, tree).catch(() => undefined)

              return box ? ` box=${JSON.stringify(box)}` : ""
            }
          : undefined,
    })

    abortError(signal)

    if (documentGeneration(st.documentState) !== generation)
      throw new CodedError(
        Browser.FailureCode.documentChanged,
        "Document changed during snapshot; request a fresh snapshot.",
      )
    refs.add(frameID, sessionID, snapshot.refs)

    return { content: snapshot.content, truncated: snapshot.truncated }
  }

  /** Moves the picker and runs its effects; resolves once they ran, so input waits for the picker to disarm. */
  async function dispatchPicker(event: PickerEvent): Promise<void> {
    const next = transitionPicker(st.pickerState, event)
    st.pickerState = next.state
    await Promise.all(next.effects.map(runPicker))
  }

  async function runPicker(effect: PickerEffect): Promise<void> {
    switch (effect.type) {
      case "arm": {
        const attempt = effect.attempt
        // Each out-of-process frame arms its own picker; the main target decides whether the picker started.
        const frames = Array.from(sessions.values(), (id) => arm(attempt, id).catch(() => undefined))

        return Promise.all([arm(attempt), ...frames]).then(
          () => dispatchPicker({ type: "arm.succeeded", attempt }),
          () => dispatchPicker({ type: "arm.failed", attempt }),
        )
      }

      case "arm-frame":
        return arm(effect.attempt, effect.sessionID).catch(() => undefined)
      case "disarm":
        return disarm()
      case "describe": {
        const attempt = effect.attempt

        return metrics
          .exclusive(() => describePick(effect.backendID, effect.sessionID))
          .then(
            (pick) =>
              dispatchPicker({ type: "describe.succeeded", attempt, target: pick.target, element: pick.element }),
            () => dispatchPicker({ type: "describe.failed", attempt }),
          )
      }

      case "pick": {
        const ref = options.shared.ref()
        picked.set(ref, effect.target)
        focusHost()
        options.inspect?.({ active: false, element: { ref: Browser.Ref.make(ref), ...effect.element } })

        return
      }

      case "flash": {
        const attempt = effect.attempt
        const target = effect.target

        return cdp
          .send("DOM.scrollIntoViewIfNeeded", { backendNodeId: target.backendID }, target.sessionID)
          .then(() =>
            cdp.send(
              "Overlay.highlightNode",
              { backendNodeId: target.backendID, highlightConfig: pickedHighlight },
              target.sessionID,
            ),
          )
          .then(
            () => dispatchPicker({ type: "flash.shown", attempt }),
            () => dispatchPicker({ type: "flash.failed", attempt }),
          )
      }

      case "hide-highlight":
        return hideHighlight()
      case "report":
        options.inspect?.({ active: effect.active })

        return
      case "timer": {
        const attempt = effect.attempt
        const phase = effect.phase
        clearTimeout(st.pickerTimer)
        st.pickerTimer = setTimeout(
          () => void dispatchPicker({ type: "timeout", phase, attempt }),
          PICKER_TIMEOUT_MS[phase],
        )
      }
    }
  }

  async function arm(attempt: number, sessionID?: string) {
    // The main target enables DOM at startup; frame targets only need it for the picker.
    if (sessionID) await cdp.send("DOM.enable", {}, sessionID)
    await cdp.send("Overlay.enable", {}, sessionID)

    // The picker may have been turned off while the domains were enabling.
    if (pickerAttempt(st.pickerState) !== attempt) return
    await cdp.send("Overlay.setInspectMode", { mode: "searchForNode", highlightConfig: inspectHighlight }, sessionID)
  }

  async function disarm() {
    await Promise.all(
      [undefined, ...sessions.values()].map((id) =>
        cdp.send("Overlay.setInspectMode", inspectOff, id).catch(() => undefined),
      ),
    )
  }

  async function describePick(backendID: number, sessionID?: string) {
    await disarm()
    // Keep the box model on the picked element, without the tooltip, while the renderer freezes the page.
    await cdp.send("Overlay.highlightNode", { backendNodeId: backendID, highlightConfig: pickedHighlight }, sessionID)
    const target = { backendID, frameID: await frameOf(backendID, sessionID), sessionID }

    const [details, box, accessible, layout] = await Promise.all([
      describe(target),
      rect(target),
      accessibility(target),
      cdp.send("Page.getLayoutMetrics"),
    ])

    await painted(sessionID)
    const visual = layout.cssVisualViewport
    const scale = contents.getZoomFactor() * metrics.applied().scale * visual.scale

    return {
      target,
      element: {
        ...details,
        ...accessible,
        rect: scaleRect({ ...box, x: box.x - visual.offsetX, y: box.y - visual.offsetY }, scale),
      },
    }
  }

  async function hideHighlight() {
    await Promise.all(
      [undefined, ...sessions.values()].map((sessionID) =>
        cdp.send("Overlay.hideHighlight", {}, sessionID).catch(() => undefined),
      ),
    )
  }

  // The picker names a node but not its frame. A target owns its root frame plus any same-process
  // child frames, so match the node's document against each child frame's content document.
  async function frameOf(backendID: number, sessionID?: string) {
    const tree = await frames()
    const owned = tree.filter((frame) => sessionFor(frame.id, tree) === sessionID)
    const root = owned.find((frame) => !frame.parentID || sessionFor(frame.parentID, tree) !== sessionID) ?? tree[0]
    const nested = owned.filter((frame) => frame !== root)

    if (!nested.length) return root.id
    // The node and its document join one object group, released even when a later call rejects.
    const objectGroup = `frame-of-${crypto.randomUUID()}`

    const described = await (async () => {
      const node = await cdp.send("DOM.resolveNode", { backendNodeId: backendID, objectGroup }, sessionID)

      const document = node.object.objectId
        ? await cdp.send(
            "Runtime.callFunctionOn",
            {
              objectId: node.object.objectId,
              functionDeclaration: "function() { return this.ownerDocument; }",
              objectGroup,
            },
            sessionID,
          )
        : undefined

      return document?.result.objectId
        ? await cdp.send("DOM.describeNode", { objectId: document.result.objectId }, sessionID)
        : undefined
    })().finally(() => void cdp.send("Runtime.releaseObjectGroup", { objectGroup }, sessionID).catch(() => undefined))

    const owners = await Promise.all(
      nested.map(async (frame) => {
        const owner = await cdp.send("DOM.getFrameOwner", { frameId: frame.id }, sessionID).catch(() => undefined)

        const iframe = owner
          ? await cdp.send("DOM.describeNode", { backendNodeId: owner.backendNodeId }, sessionID).catch(() => undefined)
          : undefined

        return { id: frame.id, document: iframe?.node.contentDocument?.backendNodeId }
      }),
    )

    return owners.find((owner) => owner.document === described?.node.backendNodeId)?.id ?? root.id
  }

  async function describe(element: Element) {
    return Schema.decodeUnknownSync(
      Schema.Struct({ label: Schema.String, selector: Schema.String, text: Schema.optionalKey(Schema.String) }),
    )(
      await call(
        element,
        `function() {
          const clip = (value, max) => (value.length > max ? value.slice(0, max - 1) + "\u2026" : value)
          const label = this.localName + (this.id ? "#" + this.id : "") + Array.from(this.classList, (name) => "." + name).join("")
          // One segment per document or shadow root, outermost first; " >>> " steps into a host's shadow root.
          const segments = []
          for (let start = this; start; ) {
            const root = start.getRootNode()
            const path = []
            for (let node = start; node; node = node.parentElement) {
              if (node.id && root.querySelectorAll("#" + CSS.escape(node.id)).length === 1) {
                path.unshift("#" + CSS.escape(node.id))
                break
              }
              if (node === node.ownerDocument.body) {
                path.unshift("body")
                break
              }
              const same = Array.from(node.parentNode?.children ?? []).filter((child) => child.localName === node.localName)
              path.unshift(CSS.escape(node.localName) + (same.length > 1 ? ":nth-of-type(" + (same.indexOf(node) + 1) + ")" : ""))
            }
            segments.unshift(path.join(" > "))
            start = root instanceof ShadowRoot ? root.host : undefined
          }
          const selector = segments.join(" >>> ")
          const text = clip((this.innerText ?? this.textContent ?? "").replace(/\\s+/g, " ").trim(), 160)
          // A cut selector is invalid syntax; leave it out rather than pass it off as usable.
          return { label: clip(label, 200), selector: selector.length > 2000 ? "" : selector, ...(text ? { text } : {}) }
        }`,
      ),
    )
  }

  async function accessibility(element: Element) {
    const tree = await cdp
      .send(
        "Accessibility.getPartialAXTree",
        { backendNodeId: element.backendID, fetchRelatives: false },
        element.sessionID,
      )
      .catch(() => undefined)

    const node = tree?.nodes.find((node) => node.backendDOMNodeId === element.backendID && !node.ignored)
    const role = String(node?.role?.value ?? "")

    const name = String(node?.name?.value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160)

    const labeled = role && !["generic", "none", "presentation"].includes(role) ? { role: role.slice(0, 128) } : {}

    return name ? { ...labeled, name } : labeled
  }

  return {
    snapshot,
    dispatchPicker,
    runPicker,
    arm,
    disarm,
    describePick,
    hideHighlight,
    frameOf,
    describe,
    accessibility,
  }
}

export type BrowserPickerOps = ReturnType<typeof createBrowserPickerOps>
