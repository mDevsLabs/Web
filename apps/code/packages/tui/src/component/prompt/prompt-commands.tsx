import { BoxRenderable, TextareaRenderable, type KeyEvent } from "@opentui/core"
import { createMemo } from "solid-js"
import { normalizePromptContent, openEditor } from "../../editor"
import { getSlashAliases } from "../../util/slash-aliases"
import { expandPromptInputPastedText, realignPromptInputMentions } from "../../prompt/mention"
import { produce } from "solid-js/store"
import { type ChipData } from "../../prompt/history"
import { Skill } from "@mdevs/mai-schema/skill"
import { DialogStash } from "../dialog-stash"
import { errorMessage } from "../../util/error"
import { DialogSkill } from "../dialog-skill"
import { Keymap, type KeymapCommand } from "../../context/keymap"
import { randomIndex } from "./prompt-helpers"

export type PromptRefs = {
  input: TextareaRenderable
  anchor: BoxRenderable
  promptPartTypeId: number
  disposed: boolean
}

export function createPromptCommands(ctx: any) {
  const {
    props,
    refs,
    store,
    setStore,
    currentLocation,
    data,
    dialog,
    toast,
    clipboard,
    richMedia,
    media,
    renderer,
    editorContext,
    auto,
    move,
    status,
    paths,
    measure,
    clearPrompt,
    dismissEditorContext,
    pasteInputText,
    client,
    restoreExtmarksFromPrompt,
    skillStyleId,
    interrupt,
    enqueuePaste,
    pasteAttachment,
    openImagePreview,
    imageAttachments,
    draftMedia,
    submit,
  } = ctx

  const promptCommands = createMemo(() =>
    [
      {
        title: "Effacer l’invite",
        name: "prompt.clear",
        category: "Invite",
        palette: undefined,
        run: () => {
          clearPrompt()
          dialog.clear()
        },
      },
      {
        title: "Envoyer l’invite",
        name: "prompt.submit",
        category: "Invite",
        palette: undefined,
        run: async (_input: string | undefined, event?: KeyEvent) => {
          event?.preventDefault()
          event?.stopPropagation()
          if (!refs.input.focused) return
          const handled = await submit()
          if (!handled) return

          dialog.clear()
        },
      },
      {
        title: "Mettre l’invite en file d’attente",
        name: "prompt.queue",
        category: "Invite",
        run: async (_input: string | undefined, event?: KeyEvent) => {
          event?.preventDefault()
          event?.stopPropagation()
          if (!refs.input.focused) return
          if (auto()?.visible && !auto()?.completeQueueableCommand()) return
          const handled = await submit("queue")
          if (!handled) return
          dialog.clear()
        },
      },
      {
        title: "Retirer le contexte de l’éditeur",
        name: "prompt.editor_context.clear",
        category: "Invite",
        enabled: Boolean(editorContext()),
        run: () => {
          dismissEditorContext()
          dialog.clear()
        },
      },
      {
        title: "Coller",
        name: "prompt.paste",
        category: "Invite",
        palette: undefined,
        run: (_input: string | undefined, event?: KeyEvent) => {
          event?.preventDefault()
          event?.stopPropagation()
          return enqueuePaste(async (changed: () => boolean) => {
            const content = await clipboard.read()
            if (changed()) return
            if (content?.mime.startsWith("image/")) {
              pasteAttachment({
                filename: "clipboard",
                uri: `data:${content.mime};base64,${content.data}`,
              })
              return
            }
            if (content?.mime === "text/plain") {
              await pasteInputText(content.data, changed)
            }
          })
        },
      },
      {
        title: richMedia() ? "Voir les médias joints" : "Voir les images jointes",
        name: "prompt.images.view",
        category: "Prompt",
        enabled: richMedia() ? draftMedia().length > 0 : imageAttachments().length > 0,
        run: () => {
          if (!richMedia()) return openImagePreview(0)
          dialog.clear()
          media.openViewer(draftMedia(), 0)
        },
      },
      {
        title: "Interrompre la session",
        name: "session.interrupt",
        category: "Session",
        palette: undefined,
        enabled: status() === "running",
        run: () => {
          if (auto()?.visible) return
          if (!refs.input.focused) return
          // TODO: this should be its own command
          if (store.mode === "shell") {
            setStore("mode", "normal")
            return
          }
          if (!props.sessionID) return

          setStore("interrupt", store.interrupt + 1)

          setTimeout(() => {
            setStore("interrupt", 0)
          }, 5000)

          if (store.interrupt >= 2) {
            void interrupt(props.sessionID).catch((error: unknown) =>
              toast.show({ message: errorMessage(error), variant: "error", duration: 5000 }),
            )
            setStore("interrupt", 0)
          }
          dialog.clear()
        },
      },
      {
        title: "Mettre les outils bloquants en arrière-plan",
        name: "session.background",
        category: "Session",
        palette: undefined,
        enabled: status() === "running",
        run: () => {
          if (auto()?.visible) return
          if (!refs.input.focused) return
          if (!props.sessionID) return

          void client.api.session.background({
            sessionID: props.sessionID,
          })
          dialog.clear()
        },
      },
      {
        title: "Ouvrir l’éditeur",
        category: "Session",
        name: "prompt.editor",
        slash: { name: "editor", aliases: [...getSlashAliases("editor")] },
        run: async () => {
          dialog.clear()

          const editorPrompt = expandPromptInputPastedText(store.prompt, store.prompt.pasted, renderer.widthMethod)
          const value = editorPrompt.text
          const content = await openEditor({
            renderer,
            value,
            cwd:
              (data.location.info()?.project.directory === "/" ? undefined : data.location.info()?.project.directory) ||
              data.location.default().directory ||
              paths.cwd,
          }).catch((error) => {
            toast.show({ title: "Impossible d’ouvrir l’éditeur", message: errorMessage(error), variant: "error" })
          })
          if (!content) return
          const normalized = normalizePromptContent(content)

          refs.input.setText(normalized)

          setStore("prompt", {
            ...realignPromptInputMentions(normalized, editorPrompt, renderer.widthMethod),
            pasted: [],
          })
          restoreExtmarksFromPrompt(store.prompt)
          refs.input.cursorOffset = measure(normalized)
        },
      },
      {
        title: "Compétences",
        name: "prompt.skills",
        category: "Prompt",
        slash: { name: "skills", aliases: [...getSlashAliases("skills")] },
        run: () => {
          dialog.replace(() => (
            <DialogSkill
              location={currentLocation.ref}
              onSelect={(skill: string) => {
                if (store.prompt.skills?.some((item: { id: string }) => item.id === skill)) return
                const text = `@${skill}`
                const start = refs.input.cursorOffset
                const end = start + measure(text)
                refs.input.insertText(text + " ")
                const part = { id: Skill.ID.make(skill), mention: { start, end, text } }
                const extmarkId = refs.input.extmarks.create({
                  start,
                  end,
                  virtual: true,
                  styleId: skillStyleId,
                  typeId: refs.promptPartTypeId,
                  data: { skill: part } satisfies ChipData,
                })
                setStore(
                  produce((draft: any) => {
                    draft.prompt.text = refs.input.plainText
                    const skills = (draft.prompt.skills ??= [])
                    const index = skills.length
                    skills.push(part)
                    draft.extmarkToPart.set(extmarkId, { type: "skill", index })
                  }),
                )
              }}
            />
          ))
        },
      },
      {
        title: "Gérer les espaces de travail",
        desc: "Gérer les espaces de travail",
        name: "session.move",
        category: "Session",
        slash: { name: "worktrees" },
        run: () => {
          move.open()
        },
      },
    ].map(
      ({ name, category, ...command }) =>
        ({
          id: name,
          group: category,
          bind: false,
          palette: true as const,
          ...command,
        }) satisfies KeymapCommand,
    ),
  )

  return promptCommands
}

export function registerPromptStashAndKeymaps(ctx: any) {
  const {
    refs,
    store,
    disabled,
    auto,
    inputTarget,
    stash,
    dialog,
    history,
    restoreStash,
    restoreExtmarksFromPrompt,
    resetComposer,
    setStore,
    cursorVersion,
    isChat,
    shell,
    measure,
  } = ctx

  const stashCommands = createMemo(() =>
    [
      {
        title: "Mettre l’invite en réserve",
        name: "prompt.stash",
        category: "Prompt",
        enabled: !!store.prompt.text,
        run: () => {
          if (!store.prompt.text) return
          stash.push({ prompt: { ...store.prompt, mode: store.mode } })
          resetComposer()
          setStore("mode", "normal")
          dialog.clear()
        },
      },
      {
        title: "Restaurer l’invite en réserve",
        name: "prompt.stash.pop",
        category: "Prompt",
        enabled: stash.list().length > 0,
        run: () => {
          const entry = stash.pop()
          if (entry) restoreStash(entry.prompt)
          dialog.clear()
        },
      },
      {
        title: "Invites en réserve",
        name: "prompt.stash.list",
        category: "Prompt",
        enabled: stash.list().length > 0,
        run: () => {
          dialog.replace(() => <DialogStash onSelect={(entry) => restoreStash(entry.prompt)} />)
        },
      },
    ].map(
      ({ name, category, ...command }) =>
        ({
          id: name,
          group: category,
          bind: false,
          palette: true as const,
          ...command,
        }) satisfies KeymapCommand,
    ),
  )

  Keymap.createLayer(() => ({
    mode: "global",
    enabled: !disabled(),
    commands: stashCommands(),
  }))

  Keymap.createLayer(() => {
    return {
      target: inputTarget,
      enabled: inputTarget() !== undefined && !disabled(),
      bindings: ["prompt.paste"],
    }
  })

  Keymap.createLayer(() => {
    return {
      target: inputTarget,
      enabled: inputTarget() !== undefined && !disabled() && store.prompt.text !== "",
      bindings: ["prompt.clear"],
    }
  })

  Keymap.createLayer(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return (
          inputTarget() !== undefined &&
          !disabled() &&
          !isChat() &&
          store.mode === "normal" &&
          !auto()?.visible &&
          refs.input?.visualCursor.offset === 0
        )
      })(),
      commands: [
        {
          bind: "!",
          title: "Mode shell",
          group: "Prompt",
          run: () => {
            setStore("placeholder", randomIndex(shell().length))
            setStore("mode", "shell")
          },
        },
      ],
    }
  })

  Keymap.createLayer(() => {
    return {
      priority: 1,
      target: inputTarget,
      enabled: inputTarget() !== undefined && !disabled() && store.mode === "shell",
      commands: [
        { bind: "escape", title: "Quitter le mode shell", group: "Prompt", run: () => setStore("mode", "normal") },
        {
          bind: "ctrl+c",
          title: "Quitter le mode shell",
          group: "Prompt",
          enabled: () => store.prompt.text === "",
          run: () => setStore("mode", "normal"),
        },
      ],
    }
  })

  Keymap.createLayer(() => {
    return {
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return (
          inputTarget() !== undefined && !disabled() && store.mode === "shell" && refs.input?.visualCursor.offset === 0
        )
      })(),
      commands: [
        { bind: "backspace", title: "Exit shell mode", group: "Prompt", run: () => setStore("mode", "normal") },
      ],
    }
  })

  Keymap.createLayer(() => {
    return {
      priority: 1,
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return inputTarget() !== undefined && !disabled() && !auto()?.visible && refs.input !== undefined
      })(),
      commands: [
        {
          id: "prompt.history.previous",
          title: "Previous prompt history",
          group: "Prompt",
          run() {
            if (refs.input.cursorOffset !== 0) {
              if (refs.input.scrollY + refs.input.visualCursor.visualRow === 0) {
                refs.input.cursorOffset = 0
                return
              }
              refs.input.moveCursorUp()
              return
            }

            const item = history.move(-1, refs.input.plainText)
            if (!item) return false
            refs.input.setText(item.text)
            setStore("prompt", item)
            setStore("mode", item.mode ?? "normal")
            restoreExtmarksFromPrompt(item)
            refs.input.cursorOffset = 0
          },
        },
      ],
    }
  })

  Keymap.createLayer(() => {
    return {
      priority: 1,
      target: inputTarget,
      enabled: (() => {
        cursorVersion()
        return inputTarget() !== undefined && !disabled() && !auto()?.visible && refs.input !== undefined
      })(),
      commands: [
        {
          id: "prompt.history.next",
          title: "Next prompt history",
          group: "Prompt",
          run() {
            const end = measure(refs.input.plainText)
            if (refs.input.cursorOffset !== end) {
              if (
                refs.input.scrollY + refs.input.visualCursor.visualRow ===
                Math.max(0, refs.input.editorView.getTotalVirtualLineCount() - 1)
              ) {
                refs.input.cursorOffset = end
                return
              }
              refs.input.moveCursorDown()
              return
            }

            const item = history.move(1, refs.input.plainText)
            if (!item) return false
            refs.input.setText(item.text)
            setStore("prompt", item)
            setStore("mode", item.mode ?? "normal")
            restoreExtmarksFromPrompt(item)
            refs.input.cursorOffset = measure(item.text)
          },
        },
      ],
    }
  })

  // Down also toggles the subagent picker; keep it moving through a multi-line prompt when history doesn't claim it.
  Keymap.createLayer(() => ({
    priority: 1,
    target: inputTarget,
    enabled: () =>
      inputTarget() !== undefined &&
      !disabled() &&
      !auto()?.visible &&
      refs.input !== undefined &&
      refs.input.scrollY + refs.input.visualCursor.visualRow < refs.input.editorView.getTotalVirtualLineCount() - 1,
    bindings: ["input.move.down"],
  }))
}
