import { BoxRenderable, RGBA, TextareaRenderable, measureEditText } from "@opentui/core"
import { createEffect, createMemo, onMount, createSignal, onCleanup, on } from "solid-js"
import path from "path"
import { useLocal } from "../../context/local"
import { useTheme, useThemes } from "../../context/theme"
import { tint } from "../../theme/color"
import { useTuiPaths, useTuiTerminalEnvironment } from "../../context/runtime"
import { useClipboard } from "../../context/clipboard"
import { useClient } from "../../context/client"
import { useRoute } from "../../context/route"
import { usePromptRef } from "../../context/prompt"
import { useSessionTabs } from "../../context/session-tabs"
import { useEvent } from "../../context/event"
import { editorSelectionKey, useEditorContext } from "../../context/editor"
import { useExit } from "../../context/exit"
import { getSlashAliases } from "../../util/slash-aliases"
import { createStore, produce, unwrap } from "solid-js/store"
import {
  emptyPrompt,
  keepPromptMedia,
  usePromptHistory,
  type ChipData,
  type PromptFile,
  type PromptInfo,
  type PromptPartRef,
} from "../../prompt/history"
import {
  appendToSessionPrompt,
  forgetRestoredSessionPrompt,
  registerComposer,
  saveDraft,
  takeDraft,
} from "./draft-stash"
import { usePromptRestore } from "../../prompt/restore"
import { computePromptTraits } from "../../prompt/traits"
import { usePromptStash } from "../../prompt/stash"
import { type AutocompleteRef } from "./autocomplete"
import { useRenderer } from "@opentui/solid"
import { useTerminalDimensions } from "../../util/terminal-dimensions"
import { Locale } from "../../util/locale"
import { errorMessage } from "../../util/error"
import { createColors, createFrames } from "../../ui/spinner"
import { useDialog } from "../../ui/dialog"
import { DialogIntegration } from "../dialog-integration"
import { useConnected } from "../use-connected"
import { useToast } from "../../ui/toast"
import { createFadeIn } from "../../util/signal"
import { useConfig, useCursorStyle, useNewDesigns } from "../../config"
import { useRichMedia } from "../../config/flag"
import { usePromptMove } from "./move"
import { readKeptAttachments, videoFilePath } from "./local-attachment"
import { useMedia } from "../../context/media"
import { mediaKind, mediaMime, type MediaItem } from "../media/model"
import { keepMediaItems } from "../media/strip"
import { locationKey, useData } from "../../context/data"
import { useLocation } from "../../context/location"
import { useArgs } from "../../context/args"
import { Keymap } from "../../context/keymap"
import { useInteractivity } from "../../context/interactivity"
import { abbreviateHome } from "../../runtime"
import type { SessionInbox } from "@mdevs/mai-schema/session-inbox"
import { deduplicatePromptImages, preserveMentionlessPromptAttachments } from "../../prompt/attachment"
import { DialogImagePreview } from "../dialog-image-preview"
import { useDirectoryRecents } from "../../prompt/directory-recents"
import { useWorkingDirectoryActions } from "../../ui/working-directory-actions"
import { truncateFilePath } from "../../ui/file-path"
import { limitLabel, useUsageLimits } from "../usage"

import {
  hasEditorRangeSelection,
  getEditorRangeLabel,
  randomIndex,
  revealedPromptMetadata,
  type PromptProps,
  type PromptRef,
} from "./prompt-helpers"
import { createPromptCommands, registerPromptStashAndKeymaps, type PromptRefs } from "./prompt-commands"
import { createPromptSubmitAndPaste } from "./prompt-submit"
import { PromptView } from "./prompt-view"

export { PromptInterruptStatus, type PromptProps, type PromptRef } from "./prompt-helpers"

export function Prompt(props: PromptProps) {
  const refs: PromptRefs = {
    input: undefined as unknown as TextareaRenderable,
    anchor: undefined as unknown as BoxRenderable,
    promptPartTypeId: 0,
    disposed: false,
  }
  const [inputTarget, setInputTarget] = createSignal<TextareaRenderable | undefined>()

  const enabled = useInteractivity()
  const disabled = () => props.disabled || !enabled()
  const leader = Keymap.useLeaderActive()
  const muted = () => leader() || props.muted
  const local = useLocal()
  const paths = useTuiPaths()
  const terminalEnvironment = useTuiTerminalEnvironment()
  const clipboard = useClipboard()
  const client = useClient()
  const editor = useEditorContext()
  const route = useRoute()
  const promptRef = usePromptRef()
  const sessionTabs = useSessionTabs()
  const data = useData()
  const directoryRecents = useDirectoryRecents()
  const keymapCommands = Keymap.useCommands()
  const currentLocation = useLocation()
  const args = useArgs()
  const config = useConfig().data
  const richMedia = useRichMedia()
  const media = useMedia()
  const cursorStyle = useCursorStyle()
  const dialog = useDialog()
  const toast = useToast()
  const status = createMemo(() => data.session.status(props.sessionID ?? ""))
  const stash = usePromptStash()
  const keymap = Keymap.use()
  const renderer = useRenderer()
  const measure = (text: string) => measureEditText(text, { widthMethod: renderer.widthMethod })
  const exit = useExit()
  const dimensions = useTerminalDimensions()
  const theme = useTheme()
  const newDesigns = useNewDesigns()
  const { currentSyntax: syntax } = useThemes()
  const animationsEnabled = createMemo(() => config.animations ?? true)
  const list = createMemo(() => props.placeholders?.normal ?? [])
  const shell = createMemo(() => props.placeholders?.shell ?? [])
  const fileContextEnabled = createMemo(() => config.prompt?.editor ?? true)
  const [dismissedEditorSelectionKey, setDismissedEditorSelectionKey] = createSignal<string>()
  const editorContext = createMemo(() => {
    const selection = fileContextEnabled() ? editor.selection() : undefined
    if (!selection) return
    return editorSelectionKey(selection) === dismissedEditorSelectionKey() ? undefined : selection
  })
  const editorPath = createMemo(() => editorContext()?.filePath)
  const editorSelectionLabel = createMemo(() => {
    const ranges = editorContext()?.ranges
    if (!ranges) return
    const first = ranges.find(hasEditorRangeSelection) ?? ranges[0]
    if (!first) return
    return [getEditorRangeLabel(first), ranges.length > 1 ? `+${ranges.length - 1}` : undefined]
      .filter(Boolean)
      .join(" ")
  })
  const editorFileLabel = createMemo(() => {
    const value = editorPath()
    if (!value) return
    const filename = path.basename(value)
    const file = /^index\.[^./]+$/.test(filename)
      ? [path.basename(path.dirname(value)), filename].filter(Boolean).join("/")
      : filename
    return `${file.split(path.sep).join("/")}${editorSelectionLabel() ?? ""}`
  })
  const editorFileLabelDisplay = createMemo(() => {
    const file = editorFileLabel()
    if (!file) return
    return Locale.truncateMiddle(file, Math.max(12, Math.min(48, Math.floor(dimensions().width / 3))))
  })
  const editorContextLabelState = createMemo(() => editor.labelState())
  const [auto, setAuto] = createSignal<AutocompleteRef>()
  const move = usePromptMove({
    projectID: () =>
      (props.sessionID ? data.session.get(props.sessionID)?.projectID : undefined) ?? data.location.info()?.project.id,
    sessionID: () => props.sessionID,
  })
  const [pendingDirectory, setPendingDirectory] = createSignal<string>()
  Keymap.createLayer(() => ({
    mode: "global",
    enabled: !disabled(),
    commands: [
      {
        id: "session.cd",
        title: "Changer de répertoire de travail",
        slash: { name: "cd", aliases: [...getSlashAliases("cd")], arguments: true },
        run: async (input) => {
          if (!input?.trim()) {
            toast.show({ message: "Le répertoire est requis", variant: "error" })
            return
          }
          const sessionID = props.sessionID
          const session = sessionID ? data.session.get(sessionID) : undefined
          const sourceProjectID = session?.projectID ?? data.location.info()?.project.id
          const value = input.trim()
          const expanded =
            value === "~" ? paths.home : value.startsWith("~/") ? path.join(paths.home, value.slice(2)) : value
          const directory = path.resolve(
            session?.location.directory ?? currentLocation.current?.directory ?? data.location.default().directory,
            expanded,
          )
          if (!sessionID) {
            setPendingDirectory(directory)
            const location = await client.api.location.get({ location: { directory } }).catch((error) => {
              toast.show({
                title: "Impossible de changer de répertoire",
                message: errorMessage(error),
                variant: "error",
              })
              return undefined
            })
            if (!location) {
              setPendingDirectory(undefined)
              return
            }
            if (sourceProjectID) directoryRecents.touch(sourceProjectID, location.directory)
            currentLocation.set(location)
            setPendingDirectory(undefined)
            return
          }
          const error = await client.api.session.move({ sessionID, directory: input }).then(
            () => undefined,
            (error) => error,
          )
          if (error) {
            toast.show({ title: "Impossible de changer de répertoire", message: errorMessage(error), variant: "error" })
            return
          }
          if (sourceProjectID) directoryRecents.touch(sourceProjectID, directory)
        },
      },
    ],
  }))
  const [cursorVersion, setCursorVersion] = createSignal(0)
  const connected = useConnected()

  function promptModelWarning() {
    toast.show({
      variant: "warning",
      message: "Connectez votre compte mAI pour envoyer un message (/login)",
      duration: 3000,
    })
    if (!connected()) {
      dialog.replace(() => <DialogIntegration />)
    }
  }

  function dismissEditorContext() {
    setDismissedEditorSelectionKey(editorSelectionKey(editorContext()))
    editor.clearSelection()
  }
  const fileStyleId = syntax().getStyleId("extmark.file")!
  const agentStyleId = syntax().getStyleId("extmark.agent")!
  const skillStyleId = syntax().getStyleId("extmark.skill")!
  const pasteStyleId = syntax().getStyleId("extmark.paste")!
  const event = useEvent()

  event.on("tui.prompt.append", (evt, { directory }) => {
    if (directory !== (currentLocation.current?.directory ?? data.location.default().directory)) return
    if (!refs.input || refs.input.isDestroyed) return
    refs.input.insertText(evt.data.text)
    refs.input.gotoBufferEnd()
  })

  createEffect(() => {
    if (!refs.input || refs.input.isDestroyed) return
    refs.input.cursorColor = disabled() ? theme.background.raised.base : theme.text.base
  })

  const [store, setStore] = createStore<{
    prompt: PromptInfo
    mode: "normal" | "shell"
    extmarkToPart: Map<number, PromptPartRef>
    interrupt: number
    placeholder: number
  }>({
    placeholder: randomIndex(list().length),
    prompt: emptyPrompt(),
    mode: "normal",
    extmarkToPart: new Map(),
    interrupt: 0,
  })
  const isChat = createMemo(() => local.agent.current()?.id === "chat")
  // Un basculement en mode Chat quitte immédiatement le mode shell local.
  createEffect(() => {
    if (isChat() && store.mode === "shell") setStore("mode", "normal")
  })
  // A single escape arms the interrupt for five seconds. The arm belongs to the run it was
  // pressed in, so leaving that run clears it and the next run starts unarmed.
  createEffect(
    on(
      status,
      (value) => {
        if (value !== "running") setStore("interrupt", 0)
      },
      { defer: true },
    ),
  )

  const history = usePromptHistory(() => ({ ...unwrap(store.prompt), mode: store.mode }))
  let pasteQueue = Promise.resolve()

  function enqueuePaste(run: (changed: () => boolean) => Promise<void>) {
    pasteQueue = pasteQueue
      .then(async () => {
        if (refs.disposed || refs.input.isDestroyed || disabled()) return
        const before = { sessionID: props.sessionID, mode: store.mode, text: refs.input.plainText }
        await run(
          () =>
            refs.disposed ||
            refs.input.isDestroyed ||
            disabled() ||
            props.sessionID !== before.sessionID ||
            store.mode !== before.mode ||
            refs.input.plainText !== before.text,
        )
      })
      .catch((error) => {
        if (!refs.disposed) toast.error(error)
      })
    return pasteQueue
  }

  const restorePrompt = usePromptRestore()
  // Interrupting before the model has answered with text or a tool call takes the prompt back, as /undo does: the
  // likeliest reason to stop that early is to reword what was just sent. A draft or a pending prompt means the user
  // has moved on to something else, so those keep the plain interrupt.
  async function interrupt(sessionID: string) {
    const takeBack = !store.prompt.text.trim() && data.session.pending.list(sessionID).length === 0
    const result = await client.api.session.interrupt({ sessionID, resume: true })
    // A repeated press finds the execution already stopping and reports nothing interrupted.
    if (!takeBack || !result.interrupted) return
    await client.api.experimental.session.wait({ sessionID })
    const messages = data.session.message.list(sessionID)
    const index = messages.findLastIndex((message) => message.type === "user")
    const message = messages[index]
    if (message?.type !== "user") return
    // A shell command, a compaction and a synthetic prompt each start a run of their own, so the one just stopped
    // wasn't this prompt's.
    const answered = messages.slice(index + 1).some((item) => {
      if (item.type === "shell" || item.type === "compaction" || item.type === "synthetic") return true
      return (
        item.type === "assistant" &&
        item.content.some((part) => part.type === "tool" || (part.type === "text" && part.text.trim()))
      )
    })
    if (answered) return
    const restored = await restorePrompt(message)
    // The model called no tool, so any file that changed meanwhile is the user's own edit.
    await client.api.session.revert.stage({ sessionID, messageID: message.id, files: false })
    // Nothing of an answer is lost and the prompt is back in the composer, so drop it for good instead of leaving a
    // "reverted" notice to redo from.
    await client.api.session.revert.commit({ sessionID })
    appendToSessionPrompt(sessionID, restored, renderer.widthMethod, { redoable: false })
  }

  const imageAttachments = createMemo(() =>
    (deduplicatePromptImages(store.prompt.files) ?? []).filter((file) => file.uri.startsWith("data:image/")),
  )
  const imagePreviewHeight = createMemo(() => Math.max(4, Math.min(8, Math.floor(dimensions().height / 4))))
  const imagePreviewWidth = createMemo(() => imagePreviewHeight() * 2)
  const visibleImageAttachments = createMemo(() => imageAttachments().slice(0, 3))

  function openImagePreview(initial: number) {
    const images = imageAttachments()
    if (images.length === 0) return
    dialog.replace(() => <DialogImagePreview images={images} initial={initial} />)
  }

  // Draft images and videos. Keeping the items that show the same file keeps their tiles as the prompt changes. A
  // `file://` uri names a file this terminal can read only when the server runs on this machine.
  const draftMedia = createMemo<readonly MediaItem[]>(
    (previous) =>
      keepMediaItems(
        previous,
        (deduplicatePromptImages(store.prompt.files) ?? []).flatMap((file, index) => {
          const mime = /^data:([^;,]+)/.exec(file.uri)?.[1] ?? mediaMime(file.path ?? file.uri) ?? ""
          const kind = mediaKind(mime, file.name)
          const local = file.uri.startsWith("file:") && terminalEnvironment.localServer === true
          if (kind === "other" || !(file.uri.startsWith("data:") || file.path || local)) return []
          const id = `draft:${file.mention?.text ?? index}`
          return [{ id, kind, mime, uri: file.uri, name: file.name, path: file.path }]
        }),
      ),
    [],
  )
  const [previewWidth, setPreviewWidth] = createSignal(dimensions().width - 6)

  createEffect(
    on(
      () => props.sessionID,
      () => {
        setStore("placeholder", randomIndex(list().length))
      },
      { defer: true },
    ),
  )

  const promptCommands = createPromptCommands({
    props,
    refs,
    store,
    setStore,
    local,
    currentLocation,
    data,
    dialog,
    toast,
    clipboard,
    richMedia,
    media,
    renderer,
    editor,
    editorContext,
    auto,
    move,
    status,
    paths,
    sessionID: props.sessionID,
    measure,
    syncExtmarksWithPromptParts,
    resetComposer: () => resetComposer(),
    clearPrompt: () => clearPrompt(),
    dismissEditorContext,
    pasteInputText: (text: string, changed: () => boolean) => pasteInputText(text, changed),
    client,
    restoreExtmarksFromPrompt,
    skillStyleId,
    disabled,
    inputTarget,
    cursorVersion,
    isChat,
    shell,
    interrupt,
    enqueuePaste,
    pasteAttachment: (f: any) => pasteAttachment(f),
    openImagePreview,
    imageAttachments,
    draftMedia,
    stash,
    restoreStash: (p: any) => restoreStash(p),
    submit: (d?: any) => submit(d),
    pasteText: (t: string, v: string) => pasteText(t, v),
    history,
    historyCommand: (d: -1 | 1) => undefined,
  })

  Keymap.createLayer(() => ({
    mode: "global",
    enabled: !disabled(),
    commands: promptCommands(),
  }))

  // `prompt.images.view` shares its default key with `session.media.view`; the draft's attachments come first.
  Keymap.createLayer(() => ({
    priority: 1,
    enabled: !disabled(),
    bindings: ["prompt.queue", "prompt.images.view"],
  }))

  Keymap.createLayer(() => ({
    enabled: !disabled(),
    bindings: [
      "prompt.submit",
      "prompt.editor",
      "prompt.editor_context.clear",
      "prompt.stash",
      "prompt.stash.pop",
      "prompt.stash.list",
      "prompt.skills",
      "session.interrupt",
      "session.background",
      "session.move",
    ],
  }))

  const ref: PromptRef = {
    get focused() {
      return !disabled() && refs.input.focused
    },
    get current() {
      return store.prompt
    },
    get mode() {
      return store.mode
    },
    focus() {
      if (disabled()) return
      refs.input.focus()
    },
    blur() {
      refs.input.blur()
    },
    setMode(mode) {
      setStore("mode", mode)
    },
    set(prompt) {
      history.reset()
      refs.input.setText(prompt.text)
      setStore("prompt", prompt)
      restoreExtmarksFromPrompt(prompt)
      refs.input.gotoBufferEnd()
    },
    reset() {
      resetComposer()
    },
    submit() {
      void submit()
    },
  }

  function resetComposer() {
    forgetRestoredSessionPrompt(stashSessionID)
    history.reset()
    refs.input.extmarks.clear()
    setStore("interrupt", 0)
    setStore("prompt", emptyPrompt())
    setStore("extmarkToPart", new Map())
    refs.input.clear()
  }

  // Captured once: the session route is keyed by sessionID, so this Prompt
  // instance belongs to exactly one tab. Reading props.sessionID lazily would
  // observe the *next* route during onCleanup and stash under the wrong tab.
  const stashSessionID = props.sessionID

  onMount(() => {
    onCleanup(registerComposer(stashSessionID, ref))
    const saved = takeDraft(stashSessionID)
    if (store.prompt.text) return
    if (saved?.prompt.text) {
      refs.input.setText(saved.prompt.text)
      setStore("prompt", saved.prompt)
      restoreExtmarksFromPrompt(saved.prompt)
      refs.input.cursorOffset = Math.min(saved.cursor, measure(saved.prompt.text))
    }
  })

  onCleanup(() => {
    refs.disposed = true
    if (store.prompt.text) {
      saveDraft(stashSessionID, { prompt: unwrap(store.prompt), cursor: refs.input.cursorOffset })
    }
    setInputTarget(undefined)
    props.ref?.(undefined)
  })

  createEffect(() => {
    if (!refs.input || refs.input.isDestroyed) return
    if (props.visible === false || disabled() || dialog.stack.length > 0 || media.viewer() !== undefined) {
      if (refs.input.focused) refs.input.blur()
      refs.input.focusable = false
      return
    }

    refs.input.focusable = true
    // Slot/plugin updates can remount the background prompt while a dialog is open.
    // Keep focus with the dialog and let the prompt reclaim it after the dialog closes.
    if (!refs.input.focused) refs.input.focus()
  })

  createEffect(() => {
    if (!refs.input || refs.input.isDestroyed) return
    refs.input.traits = {
      ...refs.input.traits,
      ...computePromptTraits({
        mode: store.mode,
        autocompleteVisible: !!auto()?.visible,
      }),
    }
  })

  function restoreExtmarksFromPrompt(prompt: PromptInfo) {
    refs.input.extmarks.clear()
    setStore("extmarkToPart", new Map())

    const parts = [
      ...(prompt.files ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "file" as const, index },
        styleId: fileStyleId,
        data: { file: unwrap(part) },
      })),
      ...(prompt.agents ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "agent" as const, index },
        styleId: agentStyleId,
        data: { agent: unwrap(part) },
      })),
      ...(prompt.skills ?? []).map((part, index) => ({
        mention: part.mention,
        ref: { type: "skill" as const, index },
        styleId: skillStyleId,
        data: { skill: unwrap(part) },
      })),
      ...prompt.pasted.map((part, index) => ({
        mention: part.source,
        ref: { type: "pasted" as const, index },
        styleId: pasteStyleId,
        data: { pasted: part.text, label: part.source.text },
      })),
    ]

    parts.forEach(({ mention, ref, styleId, data }) => {
      if (mention?.text) {
        const extmarkId = refs.input.extmarks.create({
          start: mention.start,
          end: mention.end,
          virtual: true,
          styleId,
          typeId: refs.promptPartTypeId,
          data,
        })
        setStore("extmarkToPart", (map: Map<number, PromptPartRef>) => {
          const newMap = new Map(map)
          newMap.set(extmarkId, ref)
          return newMap
        })
      }
    })
    localizeVideos(prompt)
    keepPromptMedia(prompt, paths.state)
    readKeptImages(prompt)
  }

  // A kept image goes back to its bytes, as pasted, so its preview and deduplication see it again. Its path names its
  // content, so the bytes go to the files of that path in whatever prompt the composer holds once they are read.
  function readKeptImages(prompt: PromptInfo) {
    const images = (prompt.files ?? []).filter(
      (file) => file.uri.startsWith("file:") && file.path && Bun.file(file.path).type.startsWith("image/"),
    )
    if (images.length === 0) return
    void readKeptAttachments(images, true, undefined).then((read) => {
      const bytes = new Map(read.files.map((file) => [file.path, file.uri]))
      setStore("prompt", "files", (files) =>
        files?.map((file) => {
          const uri = file.uri.startsWith("file:") ? bytes.get(file.path) : undefined
          return uri ? { ...file, uri } : file
        }),
      )
    })
  }

  // A local server's unmentioned `file://` video, such as one an undo restored, gets its path at once, so history and the
  // stash keep the file and sending reads it again and notices when it is gone. An `@` mention keeps the server's read,
  // as an `@` image does.
  function localizeVideos(prompt: PromptInfo) {
    if (terminalEnvironment.localServer !== true) return
    const local = (file: PromptFile) =>
      file.path || file.mention?.text.startsWith("@") ? undefined : videoFilePath(file.uri)
    if (!prompt.files?.some(local)) return
    // A new array, so the entry the prompt came from is left as it was.
    setStore("prompt", "files", (files) =>
      files?.map((file) => {
        const value = local(file)
        return value ? { ...file, path: value } : file
      }),
    )
  }

  // Undo restores a deleted chip's mark, with its data, after its part left the prompt.
  function rebindChip(prompt: PromptInfo, data: ChipData | undefined): PromptPartRef | undefined {
    const copy = <T extends { mention?: object }>(part: T) => ({
      ...part,
      mention: part.mention && { ...part.mention },
    })
    // A second chip for an attached file moves the first part's mention instead of adding one.
    if (data?.file && !prompt.files?.some((file) => file.uri === data.file?.uri))
      return { type: "file", index: (prompt.files ??= []).push(copy(data.file)) - 1 }
    if (data?.agent) return { type: "agent", index: (prompt.agents ??= []).push(copy(data.agent)) - 1 }
    if (data?.skill) return { type: "skill", index: (prompt.skills ??= []).push(copy(data.skill)) - 1 }
  }

  function syncExtmarksWithPromptParts() {
    const allExtmarks = refs.input.extmarks.getAllForTypeId(refs.promptPartTypeId)
    setStore(
      produce((draft) => {
        const newMap = new Map<number, PromptPartRef>()
        const fileExtmarks = new Map<number, NonNullable<PromptInfo["files"]>[number]>()
        const files: NonNullable<PromptInfo["files"]> = []
        const agents: NonNullable<PromptInfo["agents"]> = []
        const skills: NonNullable<PromptInfo["skills"]> = []
        const pasted: PromptInfo["pasted"] = []

        for (const extmark of allExtmarks) {
          // Undo restores the extmark after its entry in the live prompt has been removed.
          if (typeof extmark.data?.pasted === "string" && typeof extmark.data?.label === "string") {
            if (refs.input.getTextRange(extmark.start, extmark.end) !== extmark.data.label) {
              refs.input.extmarks.delete(extmark.id)
              continue
            }
            newMap.set(extmark.id, { type: "pasted", index: pasted.length })
            pasted.push({
              text: extmark.data.pasted,
              source: { start: extmark.start, end: extmark.end, text: extmark.data.label },
            })
            continue
          }
          const ref = draft.extmarkToPart.get(extmark.id) ?? rebindChip(draft.prompt, extmark.data)
          if (!ref) continue
          if (ref.type === "file") {
            const part = draft.prompt.files?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            files.push(part)
            fileExtmarks.set(extmark.id, part)
            continue
          }
          if (ref.type === "agent") {
            const part = draft.prompt.agents?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            const index = agents.length
            agents.push(part)
            newMap.set(extmark.id, { type: "agent", index })
            continue
          }
          if (ref.type === "skill") {
            const part = draft.prompt.skills?.[ref.index]
            if (!part?.mention) continue
            part.mention.start = extmark.start
            part.mention.end = extmark.end
            const index = skills.length
            skills.push(part)
            newMap.set(extmark.id, { type: "skill", index })
          }
        }

        const nextFiles = preserveMentionlessPromptAttachments(draft.prompt.files, files)
        const fileIndices = new Map(nextFiles.map((file, index) => [file, index]))
        for (const [extmark, file] of fileExtmarks) {
          const index = fileIndices.get(file)
          if (index !== undefined) newMap.set(extmark, { type: "file", index })
        }

        // Each content change syncs; replace a list only when its parts changed, so typing notifies no reader.
        const same = <T,>(next: T[], prev: T[] | undefined) =>
          next.length === (prev?.length ?? 0) && next.every((part, index) => part === prev?.[index])
        draft.extmarkToPart = newMap
        if (!same(nextFiles, draft.prompt.files)) draft.prompt.files = nextFiles
        if (!same(agents, draft.prompt.agents)) draft.prompt.agents = agents
        if (!same(skills, draft.prompt.skills)) draft.prompt.skills = skills
        if (!same(pasted, draft.prompt.pasted)) draft.prompt.pasted = pasted
      }),
    )
  }

  function restoreStash(prompt: PromptInfo) {
    ref.set(prompt)
    setStore("mode", prompt.mode ?? "normal")
  }

  registerPromptStashAndKeymaps({
    refs,
    store,
    disabled,
    auto,
    inputTarget,
    stash,
    dialog,
    history,
    pasteText: (t: string, v: string) => pasteText(t, v),
    restoreStash,
    restoreExtmarksFromPrompt,
    resetComposer,
    setStore,
    cursorVersion,
    isChat,
    shell,
    measure,
    submit,
  })

  let submitting = false
  async function submit(delivery: SessionInbox.Delivery = "steer") {
    if (disabled()) return false
    // Prevent overlapping invocations (e.g. a double-pressed Enter, or the
    // input's native onSubmit racing another dispatch). Without this guard,
    // a second call slips past the empty-input check before the first call
    // clears `store.prompt.text`, then awaits its own `session.create` and
    // ultimately reads the now-empty store — sending a phantom empty prompt
    // to a freshly created session.
    if (submitting) return false
    submitting = true
    try {
      return await submitInner(delivery)
    } finally {
      submitting = false
    }
  }

  const { submitInner, pasteText, expandPastedText, pasteInputText, pasteAttachment, clearPrompt } =
    createPromptSubmitAndPaste({
      props,
      refs,
      store,
      setStore,
      local,
      client,
      route,
      data,
      event,
      toast,
      dialog,
      renderer,
      editor,
      editorContext,
      auto,
      move,
      status,
      paths,
      config,
      args,
      connected,
      richMedia,
      media,
      sessionTabs,
      terminalEnvironment,
      history,
      stash,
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
    })

  // Keep the last resolved prompt display visible while destination catalogs load;
  // availability and submission still use the live location-scoped catalog.
  const promptDisplay = createMemo<{
    agentLabel: string | undefined
    agentColor: RGBA | undefined
    modelLabel: string
    providerLabel: string
    variant: string | undefined
  }>(
    (previous) => {
      const location = currentLocation.ref ?? data.location.default()
      const sessionLocation = props.sessionID ? data.session.get(props.sessionID)?.location : location
      if (!sessionLocation || locationKey(sessionLocation) !== locationKey(location)) return previous

      const loading = data.location.agent.list(location) === undefined || !local.model.catalogReady
      const error = currentLocation.error
      const failed = error && locationKey(error.location) === locationKey(location)
      if (loading && !failed) return previous

      const agent = local.agent.current()
      const model = local.model.parsed()
      return {
        agentLabel: agent ? agent.name || (agent.id === "build" ? "Agent" : Locale.titlecase(agent.id)) : undefined,
        agentColor: agent ? local.agent.color(agent.id) : undefined,
        modelLabel: model.model,
        providerLabel: model.provider,
        variant: local.model.variant.current(),
      }
    },
    {
      agentLabel: undefined,
      agentColor: undefined,
      modelLabel: local.model.parsed().model,
      providerLabel: local.model.parsed().provider,
      variant: undefined,
    },
  )
  // What the workspace's limits leave for the selected model, once it is running low. Only MaiCode Console limits
  // models, so only a model it serves loads them.
  const limits = useUsageLimits()
  createEffect(() => {
    const selected = local.model.current()
    if (selected && limits.served(selected.providerID) && limits.info() === undefined) limits.load()
  })
  const limit = createMemo(() => {
    const selected = local.model.current()
    const model = limits
      .models()
      .find((item) => item.providerID === selected?.providerID && item.id === selected?.modelID)
    return model ? limitLabel(limits.usage(model), model) : undefined
  })
  const highlight = createMemo(() => {
    if (muted()) return theme.border.base
    if (store.mode === "shell")
      // The new designs' interactive color matches the first agent's, so shell takes the second categorical color.
      return newDesigns() ? (theme.categorical[1] ?? theme.categorical[0])[400] : theme.text.action.primary.selected
    return promptDisplay().agentColor ?? theme.border.base
  })
  const agentLabel = createMemo(() => (store.mode === "shell" ? "Shell" : promptDisplay().agentLabel))
  const animateMetadata = !revealedPromptMetadata.has(local)
  const metadataAnimationsEnabled = () => animationsEnabled() && animateMetadata
  const agentMetaAlpha = createFadeIn(() => !!agentLabel(), metadataAnimationsEnabled)
  const modelMetaAlpha = createFadeIn(
    () => !!promptDisplay().agentLabel && store.mode === "normal",
    metadataAnimationsEnabled,
  )
  const variantMetaAlpha = createFadeIn(
    () => !!promptDisplay().agentLabel && store.mode === "normal" && !!promptDisplay().variant,
    metadataAnimationsEnabled,
  )
  createEffect(() => {
    if (agentLabel()) revealedPromptMetadata.add(local)
  })
  const borderHighlight = createMemo(() => tint(theme.border.base, highlight(), agentMetaAlpha()))
  const footerInput = () => ({
    sessionID: props.sessionID,
    mode: store.mode,
    showDetails: store.interrupt === 0 || dimensions().width >= 80,
  })

  const placeholderText = createMemo(() => {
    const value = (() => {
      if (store.mode === "shell") {
        if (!shell().length) return undefined
        return `Exécuter une commande… « ${shell()[store.placeholder % shell().length]} »`
      }
      if (isChat()) {
        return "Posez une question… (/ commandes, sans accès aux fichiers locaux)"
      }
      if (!list().length) return undefined
      return `Demandez n'importe quoi… « ${list()[store.placeholder % list().length]} »`
    })()
    if (!value) return undefined
    const width = dimensions().width < 44 ? dimensions().width - 5 : Math.min(75, dimensions().width - 4) - 5
    return Locale.takeWidth(value, Math.max(1, width)).trimEnd()
  })
  const footerLocation = createMemo(() => {
    if (!props.sessionID) {
      // No session yet: show where the next session will be created.
      return currentLocation.ref ?? data.location.default()
    }
    if (status() !== "idle") return
    return data.session.get(props.sessionID)?.location
  })
  const locationLabel = createMemo(() => {
    if (isChat()) return "Mode Chat · Hors dépôt local"
    const pending = pendingDirectory()
    const location = pending ? { directory: pending } : footerLocation()
    if (!location) return
    const directory = abbreviateHome(location.directory, paths.home)
    const branch = data.location.vcs.info(location)?.branch.current
    return branch ? `${directory}:${branch}` : directory
  })
  const [locationWidth, setLocationWidth] = createSignal(dimensions().width)
  const locationLabelDisplay = createMemo(() => {
    const label = locationLabel()
    if (!label) return
    return truncateFilePath(label, locationWidth())
  })
  const locationActions = useWorkingDirectoryActions({
    directory: () => footerLocation()?.directory,
    onMove: () => void move.open(),
  })

  const spinnerDef = createMemo(() => {
    const color = promptDisplay().agentColor ?? theme.border.base
    return {
      frames: createFrames({
        color,
        style: "blocks",
        inactiveFactor: 0.6,
        // enableFading: false,
        minAlpha: 0.3,
      }),
      color: createColors({
        color,
        style: "blocks",
        inactiveFactor: 0.6,
        // enableFading: false,
        minAlpha: 0.3,
      }),
    }
  })
  const maxHeight = createMemo(() => Math.max(6, Math.floor(dimensions().height / 3)))

  const promptBg = createMemo(() => theme.decrease(theme.background.raised.base))

  return (
    <PromptView
      props={props}
      ref={ref}
      refs={refs}
      store={store}
      setStore={setStore}
      disabled={disabled}
      muted={muted}
      dimensions={dimensions}
      theme={theme}
      newDesigns={newDesigns}
      syntax={syntax}
      cursorStyle={cursorStyle}
      config={config}
      status={status}
      spinnerDef={spinnerDef}
      borderHighlight={borderHighlight}
      promptBg={promptBg}
      highlight={highlight}
      maxHeight={maxHeight}
      placeholderText={placeholderText}
      isChat={isChat}
      local={local}
      promptDisplay={promptDisplay}
      limit={limit}
      agentLabel={agentLabel}
      agentMetaAlpha={agentMetaAlpha}
      modelMetaAlpha={modelMetaAlpha}
      variantMetaAlpha={variantMetaAlpha}
      editorContext={editorContext}
      editorFileLabelDisplay={editorFileLabelDisplay}
      editorContextLabelState={editorContextLabelState}
      dismissEditorContext={dismissEditorContext}
      fileStyleId={fileStyleId}
      agentStyleId={agentStyleId}
      skillStyleId={skillStyleId}
      pasteStyleId={pasteStyleId}
      setCursorVersion={setCursorVersion}
      setInputTarget={setInputTarget}
      setPreviewWidth={setPreviewWidth}
      setAuto={setAuto}
      auto={auto}
      keymap={keymap}
      animationsEnabled={animationsEnabled}
      move={move}
      setLocationWidth={setLocationWidth}
      footerInput={footerInput}
      locationLabelDisplay={locationLabelDisplay}
      locationActions={locationActions}
      draftMedia={draftMedia}
      media={media}
      visibleImageAttachments={visibleImageAttachments}
      imageAttachments={imageAttachments}
      imagePreviewWidth={imagePreviewWidth}
      imagePreviewHeight={imagePreviewHeight}
      previewWidth={previewWidth}
      openImagePreview={openImagePreview}
      enqueuePaste={enqueuePaste}
      pasteInputText={pasteInputText}
      pasteAttachment={pasteAttachment}
      expandPastedText={expandPastedText}
      syncExtmarksWithPromptParts={syncExtmarksWithPromptParts}
      submit={submit}
      resetComposer={resetComposer}
      renderer={renderer}
      data={data}
      directoryRecents={directoryRecents}
      paths={paths}
      richMedia={richMedia}
    />
  )
}
