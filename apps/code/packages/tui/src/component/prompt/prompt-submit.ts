import { stripAnsiSequences } from "@opentui/core"
import path from "path"
import { useLocal } from "../../context/local"
import { useTuiPaths, useTuiTerminalEnvironment } from "../../context/runtime"
import { useClient } from "../../context/client"
import { useRoute } from "../../context/route"
import { usePromptRef } from "../../context/prompt"
import { useLocation } from "../../context/location"
import { useSessionTabs } from "../../context/session-tabs"
import { useEvent } from "../../context/event"
import { useEditorContext, type EditorSelection } from "../../context/editor"
import { isExitBareWord, isExitSlashInput } from "../../util/slash-aliases"
import { parseSlashHead } from "../../prompt/parse"
import { produce, unwrap } from "solid-js/store"
import {
  promptMediaDirectory,
  promptServer,
  type ChipData,
  type PromptFile,
  type PromptInfo,
} from "../../prompt/history"
import { saveDraft, takeDraft } from "./draft-stash"
import { expandTrackedPastedText } from "../../prompt/part"
import { usePromptStash } from "../../prompt/stash"
import { type AutocompleteRef } from "./autocomplete"
import { useRenderer } from "@opentui/solid"
import { errorMessage } from "../../util/error"
import { useDialog } from "../../ui/dialog"
import { useConnected } from "../use-connected"
import { useToast } from "../../ui/toast"
import { useConfig } from "../../config"
import { usePromptMove } from "./move"
import {
  oversizedPastedVideo,
  isKeptAttachment,
  promptFilesForServer,
  readKeptAttachments,
  resolvePastedAttachments,
} from "./local-attachment"
import { useMedia } from "../../context/media"
import { useData } from "../../context/data"
import { useArgs } from "../../context/args"
import { typedSkillMentions } from "../../prompt/mention"
import { Skill } from "@mdevs/mai-schema/skill"
import { type KeymapCommand } from "../../context/keymap"
import type { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { promptAttachmentLabel } from "../../prompt/attachment"

import {
  argumentSlash,
  directSlash,
  DRAFT_RETENTION_MIN_CHARS,
  formatEditorContext,
  type PromptProps,
} from "./prompt-helpers"
import type { PromptRefs } from "./prompt-commands"

export function createPromptSubmitAndPaste(ctx: {
  props: PromptProps
  refs: PromptRefs
  store: any
  setStore: any
  local: ReturnType<typeof useLocal>
  client: ReturnType<typeof useClient>
  route: ReturnType<typeof useRoute>
  data: ReturnType<typeof useData>
  event: ReturnType<typeof useEvent>
  toast: ReturnType<typeof useToast>
  dialog: ReturnType<typeof useDialog>
  renderer: ReturnType<typeof useRenderer>
  editor: ReturnType<typeof useEditorContext>
  editorContext: () => EditorSelection | undefined
  auto: () => AutocompleteRef | undefined
  move: ReturnType<typeof usePromptMove>
  status: () => any
  paths: ReturnType<typeof useTuiPaths>
  config: ReturnType<typeof useConfig>["data"]
  args: ReturnType<typeof useArgs>
  connected: ReturnType<typeof useConnected>
  richMedia: () => boolean
  media: ReturnType<typeof useMedia>
  sessionTabs: ReturnType<typeof useSessionTabs>
  terminalEnvironment: ReturnType<typeof useTuiTerminalEnvironment>
  history: any
  stash: ReturnType<typeof usePromptStash>
  exit: any
  currentLocation: ReturnType<typeof useLocation>
  measure: (text: string) => number
  pasteStyleId: number
  promptModelWarning: () => void
  promptRef: ReturnType<typeof usePromptRef>
  syncExtmarksWithPromptParts: () => void
  restoreExtmarksFromPrompt: (prompt: PromptInfo) => void
  resetComposer: () => void
  keymapCommands: () => readonly KeymapCommand[]
}) {
  const {
    props,
    refs,
    store,
    setStore,
    local,
    client,
    route,
    data,
    toast,
    renderer,
    editor,
    editorContext,
    auto,
    move,
    paths,
    config,
    args,
    connected,
    richMedia,
    sessionTabs,
    terminalEnvironment,
    history,
    exit,
    currentLocation,
    measure,
    pasteStyleId,
    promptModelWarning,
    promptRef,
    syncExtmarksWithPromptParts,
    restoreExtmarksFromPrompt,
    resetComposer,
    keymapCommands,
  } = ctx

  async function submitInner(delivery: SessionInbox.Delivery) {
    // IME: double-defer may fire before onContentChange flushes the last
    // composed character (e.g. Korean hangul) to the store, so read
    // plainText directly and sync before any downstream reads.
    if (refs.input && !refs.input.isDestroyed && refs.input.plainText !== store.prompt.text) {
      setStore("prompt", "text", refs.input.plainText)
      syncExtmarksWithPromptParts()
    }
    if (move.creating()) return false
    if (auto()?.visible) return false
    const trimmed = store.prompt.text.trim()
    if (!trimmed && (!props.sessionID || store.mode === "shell" || delivery === "queue"))
      return delivery === "steer" ? (await props.onEmptySubmit?.()) === true : false
    const exitWord = isExitBareWord(trimmed) || isExitSlashInput(trimmed)
    const inputText = expandTrackedPastedText(
      store.prompt.text,
      refs.input.extmarks.getAllForTypeId(refs.promptPartTypeId).flatMap((extmark) => {
        const ref = store.extmarkToPart.get(extmark.id)
        if (ref?.type !== "pasted") return []
        const part = store.prompt.pasted[ref.index]
        if (!part) return []
        return [{ start: extmark.start, end: extmark.end, text: part.text }]
      }),
      renderer.widthMethod,
    )
    const slash = argumentSlash(inputText, keymapCommands()) ?? directSlash(inputText, keymapCommands())
    if (delivery === "queue" && (store.mode === "shell" || exitWord || slash)) {
      toast.show({ message: "Cette invite ne peut pas être mise en file d’attente", variant: "warning" })
      return false
    }
    if (exitWord) {
      void exit()
      return true
    }
    if (slash) {
      clearPrompt()
      await slash.command.run("input" in slash && typeof slash.input === "string" ? slash.input : undefined)
      return true
    }
    const slashHead = parseSlashHead(inputText, /\s/)
    const isCommand =
      slashHead !== undefined &&
      (data.location.command.list(currentLocation.ref) ?? []).some((command) => command.name === slashHead.name)
    const editorSelection = editorContext()
    const pendingEditorSelection = editorSelection && editor.labelState() === "pending" ? editorSelection : undefined
    if (delivery === "queue" && pendingEditorSelection) {
      toast.show({ message: "Le contexte de l’éditeur ne peut pas être mis en file d’attente", variant: "warning" })
      return false
    }
    const providerCatalog = data.location.provider.list(currentLocation.ref)
    if (providerCatalog !== undefined && !connected()) {
      void promptModelWarning()
      return false
    }
    const agent = local.agent.current(props.sessionID)
    if (!agent) return false
    const selection = local.model.selection(props.sessionID)
    if (!selection) {
      void promptModelWarning()
      return false
    }
    const usesModel = !props.sessionID || store.mode !== "shell"
    if (usesModel && !local.model.available(selection)) {
      toast.show({
        title: "Model unavailable",
        message: `${selection.providerID}/${selection.modelID} is not available in this session's location`,
        variant: "warning",
      })
      return false
    }

    // Snapshot the composer and clear it synchronously, before the first await.
    // Everything below reads the snapshot: text typed while a request is in
    // flight lands in the already-empty composer and survives, and prompt
    // history records exactly what was submitted instead of the live store
    // (which may have absorbed mid-flight typing). Failure paths restore the
    // snapshot unless the user has started typing something new.
    const currentMode = store.mode
    // Une compétence saisie sous la forme `@skill-id` s’attache aussi sans passer par la liste.
    const typedSkills =
      currentMode === "shell"
        ? []
        : typedSkillMentions(
            store.prompt,
            (data.location.skill.list(currentLocation.ref) ?? []).map((skill) => skill.id),
            renderer.widthMethod,
          ).map((skill) => ({ id: Skill.ID.make(skill.id), mention: skill.mention }))
    const entry = {
      ...store.prompt,
      skills: typedSkills.length ? [...(store.prompt.skills ?? []), ...typedSkills] : store.prompt.skills,
      mode: currentMode,
    }
    if (trimmed) {
      resetComposer()
      props.onSubmit?.()
    }
    const restoreEntry = () => {
      if (refs.disposed || refs.input.isDestroyed || refs.input.plainText !== "") return
      refs.input.setText(entry.text)
      setStore("prompt", entry)
      setStore("mode", entry.mode ?? "normal")
      restoreExtmarksFromPrompt(entry)
      refs.input.cursorOffset = measure(entry.text)
    }
    const fail = (title: string, error: unknown) => {
      toast.show({ title, message: errorMessage(error), variant: "error" })
      restoreEntry()
    }
    const attempt = async (title: string, run: () => Promise<unknown>) => {
      return run().then(
        () => true,
        (error: unknown) => {
          fail(title, error)
          return false
        },
      )
    }

    const variant = selection.variant
    let sessionID = props.sessionID
    let session = sessionID ? data.session.get(sessionID) : undefined
    let finishMoveProgress = false
    // New-session sends wait for creation and environment setup.
    let newSession: { gate: Promise<unknown>; recover: (error: unknown) => void } | undefined
    if (sessionID == null) {
      const directory = await move.getDirectory()
      if (move.pending() && !directory) {
        restoreEntry()
        return false
      }
      finishMoveProgress = Boolean(move.progress())
      // The location context is where the next session is created: seeded by the home
      // route (launch cwd, inherited session location, or picked project) and updated
      // by /cd before a session exists.
      const location = currentLocation.ref ?? data.location.default()

      // Optimistic create: the data layer mints the ID client-side and admits
      // a local session record synchronously, so the navigation below happens
      // immediately — enter feels sent even while the create round-trip is in
      // flight. Sends against the new session gate on the request.
      const newSessionID = args.takeNewSessionID()
      const created = data.session.create({
        id: newSessionID,
        location: directory ? { directory } : location,
        agent: agent.id,
        model: {
          providerID: selection.providerID,
          id: selection.modelID,
          variant,
        },
      })
      if (newSessionID !== undefined) created.request.catch(() => args.restoreNewSessionID(newSessionID))
      sessionID = created.id
      session = data.session.get(created.id)
      newSession = {
        gate: created.request.then(async (info) => {
          if (terminalEnvironment.variables !== undefined) {
            await client.api.session.environment({ sessionID: created.id, variables: terminalEnvironment.variables })
          }
        }),
        recover: (error) => {
          toast.show({
            title: data.session.get(created.id)
              ? "Échec de la préparation de la session"
              : "Échec de la création de la session",
            message: errorMessage(error),
            variant: "error",
          })
          const active =
            route.data.type === "session" && route.data.sessionID === created.id ? promptRef.current : undefined
          const current = active?.current
          const draft = current?.text
            ? { prompt: { ...unwrap(current) }, cursor: Infinity }
            : (takeDraft(created.id) ?? { prompt: entry, cursor: Infinity })
          saveDraft(undefined, draft)
          active?.reset()
          if (sessionTabs.enabled()) {
            sessionTabs.close(created.id)
          } else if (route.data.type === "session" && route.data.sessionID === created.id) {
            route.navigate({ type: "home" })
          }
        },
      }
    }

    const target = sessionID
    const prepareAgent = async () => {
      if (!session) {
        await data.session.sync(target)
        session = data.session.get(target)
      }
      if (session?.agent !== agent.id) {
        await client.api.session.switchAgent({ sessionID: target, agent: agent.id })
      }
    }
    const commitModel = () => {
      const model = { providerID: selection.providerID, id: selection.modelID, variant }
      const cancelCommit = local.model.trackSessionCommit(target, model, agent.id)
      return client.api.session.switchModel({ sessionID: target, model }).catch((error) => {
        cancelCommit()
        throw new Error(`Échec du changement de modèle : ${errorMessage(error)}`, { cause: error })
      })
    }
    const commitSelection = async () => {
      await prepareAgent()
      await commitModel()
    }
    if (!trimmed) {
      // Blank Enter in an existing session commits the composer's agent and
      // model selection, then hands off to the route (queued prompt promotion).
      await attempt("Échec de la préparation de la session", async () => {
        await commitSelection()
        await props.onEmptySubmit?.()
      })
      return true
    }
    history.append(entry)
    // Files history or the stash kept as local paths are sent as the bytes read now, never as this machine's paths.
    const localServer = terminalEnvironment.localServer === true
    const server = richMedia() ? promptServer(client.url) : undefined
    const kept = entry.files?.some((file: PromptFile) => isKeptAttachment(file, localServer, server))
      ? await readKeptAttachments(entry.files, localServer, server)
      : undefined
    if (kept?.unreadable.length)
      toast.show({
        message: `Impossible de relire ${kept.unreadable.join(", ")}, le prompt a donc été envoyé sans ${kept.unreadable.length === 1 ? "lui" : "eux"}`,
        variant: "warning",
      })
    if (currentMode === "shell") {
      move.startSubmit()
      const send = () => client.api.session.shell({ sessionID: target, command: inputText })
      void (newSession ? newSession.gate.then(send) : send()).catch((error) =>
        newSession ? newSession.recover(error) : fail("Échec de l'exécution de la commande shell", error),
      )
      setStore("mode", "normal")
    } else if (slashHead && isCommand) {
      const send = async () => {
        // Commands inherit the composer selection; command-specific overrides
        // remain server-owned and run after this preparation.
        await commitSelection()
        return client.api.session.command({
          sessionID: target,
          name: slashHead.name,
          text: slashHead.arguments,
          files: promptFilesForServer(kept?.files ?? entry.files, localServer, promptMediaDirectory(paths.state)),
          agents: entry.agents,
          skills: entry.skills?.length ? entry.skills : undefined,
          delivery,
        })
      }
      void (newSession ? newSession.gate.then(send) : send()).catch((error) =>
        newSession ? newSession.recover(error) : fail("Échec de l'exécution de la commande", error),
      )
    } else {
      move.startSubmit()
      if (!(await attempt("Échec de la préparation de la session", prepareAgent))) return true
      // Revert must settle before optimistic admission: its committed echo
      // splices every local row at or after the boundary, which would include
      // a freshly admitted prompt.
      if (
        session?.revert &&
        !(await attempt("Échec de la validation du retour en arrière", () =>
          client.api.session.revert.commit({ sessionID: target }),
        ))
      )
        return false
      if (pendingEditorSelection) {
        // Keep editor context hidden while admitting it before the corresponding user prompt.
        const send = () =>
          client.api.session.synthetic({
            sessionID: target,
            text: formatEditorContext(pendingEditorSelection),
            resume: false,
          })
        // Fold into the setup gate so the context still admits before the
        // user prompt once the session exists.
        if (newSession) newSession.gate = newSession.gate.then(send)
        else if (!(await attempt("Failed to send editor context", send))) return false
      }
      // The data layer admits optimistically: the prompt renders immediately
      // and rolls back if the server rejects it, so submission does not wait
      // on the network. On rejection the row is already rolled back; restore
      // the composer unless the user has started typing something new.
      data.session
        .prompt({
          sessionID: target,
          text: inputText,
          files: promptFilesForServer(kept?.files ?? entry.files, localServer, promptMediaDirectory(paths.state)),
          agents: entry.agents,
          skills: entry.skills?.length ? entry.skills : undefined,
          delivery,
          gate: newSession?.gate,
          // Commit the captured selection after earlier admissions, including
          // compaction setup. Cached state may still precede their SSE echoes;
          // the server makes an unchanged selection a no-op.
          prepare: commitModel,
        })
        .catch((error) => (newSession ? newSession.recover(error) : fail("Failed to send prompt", error)))
      if (pendingEditorSelection) editor.markSelectionSent()
    }

    // Optimistic admission puts the message in the store synchronously, so
    // the session view renders it on arrival.
    if (!props.sessionID) {
      if (pendingEditorSelection) editor.preserveSelectionFromNewSession()
      // Text typed while session creation was in flight lives in this (home)
      // prompt, which unmounts on navigation and would stash it under the
      // home key. Re-stash it under the new session so that composer restores
      // it, and clear it here so onCleanup does not also stash it for home.
      if (!refs.disposed && !refs.input.isDestroyed && store.prompt.text) {
        // Copy before clearing: unwrap returns the live store target, and the
        // resetComposer store write merges into that same object.
        saveDraft(sessionID, { prompt: { ...unwrap(store.prompt) }, cursor: refs.input.cursorOffset })
        resetComposer()
      }
      route.navigate({
        type: "session",
        sessionID,
      })
    }
    if (finishMoveProgress) move.finishSubmit()
    return true
  }

  function pasteText(text: string, virtualText: string) {
    const currentOffset = refs.input.cursorOffset
    const extmarkStart = currentOffset
    const extmarkEnd = extmarkStart + measure(virtualText)

    refs.input.insertText(virtualText + " ")

    const extmarkId = refs.input.extmarks.create({
      start: extmarkStart,
      end: extmarkEnd,
      virtual: true,
      styleId: pasteStyleId,
      typeId: refs.promptPartTypeId,
      data: { pasted: text, label: virtualText },
    })

    setStore(
      produce((draft: any) => {
        const index = draft.prompt.pasted.length
        draft.prompt.pasted.push({
          text,
          source: { start: extmarkStart, end: extmarkEnd, text: virtualText },
        })
        draft.extmarkToPart.set(extmarkId, { type: "pasted", index })
      }),
    )
  }

  function expandPastedText(extmarkId: number) {
    const extmark = refs.input.extmarks.get(extmarkId)
    const ref = store.extmarkToPart.get(extmarkId)
    if (!extmark || ref?.type !== "pasted") return false
    const part = store.prompt.pasted[ref.index]
    if (!part) return false

    refs.input.setSelection(extmark.start, extmark.end)
    refs.input.insertText(part.text)
    return true
  }

  async function pasteInputText(text: string, changed: () => boolean) {
    const normalizedText = stripAnsiSequences(text).replace(/\r\n?/g, "\n")
    const pastedContent = normalizedText.trim()
    const attachments = await resolvePastedAttachments(pastedContent, terminalEnvironment.platform, richMedia())
    const oversized =
      !attachments && richMedia() ? await oversizedPastedVideo(pastedContent, terminalEnvironment.platform) : undefined
    if (changed()) return
    if (oversized)
      toast.show({
        message: `${path.basename(oversized)} is over the attachment size limit, so its path was pasted as text`,
        variant: "warning",
      })
    if (attachments) {
      attachments.forEach((attachment) => {
        if (attachment.type === "text") {
          pasteText(attachment.content, `[SVG: ${attachment.filename || "image"}]`)
          return
        }
        pasteAttachment(attachment)
      })
      return
    }

    const lineCount = (pastedContent.match(/\n/g)?.length ?? 0) + 1
    if ((lineCount >= 3 || pastedContent.length > 150) && config.prompt?.paste !== "full") {
      const extmark = refs.input.extmarks.getAllForTypeId(refs.promptPartTypeId).find((extmark) => {
        const ref = store.extmarkToPart.get(extmark.id)
        return (
          (extmark.end === refs.input.cursorOffset || extmark.end + 1 === refs.input.cursorOffset) &&
          ref?.type === "pasted" &&
          store.prompt.pasted[ref.index]?.text === pastedContent
        )
      })
      if (extmark && expandPastedText(extmark.id)) return
      pasteText(pastedContent, `[Pasted ~${lineCount} lines]`)
      return
    }

    refs.input.insertText(normalizedText)
  }

  function pasteAttachment(file: { filename?: string; uri: string; path?: string }) {
    const currentOffset = refs.input.cursorOffset
    const extmarkStart = currentOffset
    const virtualText = promptAttachmentLabel(store.prompt.files, { uri: file.uri, name: file.filename })
    const extmarkEnd = extmarkStart + measure(virtualText)
    const textToInsert = virtualText + " "

    refs.input.insertText(textToInsert)

    const part: NonNullable<PromptInfo["files"]>[number] = {
      uri: file.uri,
      name: file.filename,
      path: file.path,
      mention: {
        start: extmarkStart,
        end: extmarkEnd,
        text: virtualText,
      },
    }
    const extmarkId = refs.input.extmarks.create({
      start: extmarkStart,
      end: extmarkEnd,
      virtual: true,
      styleId: pasteStyleId,
      typeId: refs.promptPartTypeId,
      data: { file: part } satisfies ChipData,
    })

    setStore(
      produce((draft: any) => {
        const files = (draft.prompt.files ??= [])
        const index = files.length
        files.push(part)
        draft.extmarkToPart.set(extmarkId, { type: "file", index })
      }),
    )
  }

  function clearPrompt() {
    if (
      store.prompt.text.trim().length >= DRAFT_RETENTION_MIN_CHARS ||
      store.prompt.pasted.length > 0 ||
      (store.prompt.files?.length ?? 0) > 0 ||
      (store.prompt.agents?.length ?? 0) > 0
    ) {
      history.append({
        ...store.prompt,
        mode: store.mode,
      })
    }
    resetComposer()
  }

  return { submitInner, pasteText, expandPastedText, pasteInputText, pasteAttachment, clearPrompt }
}
