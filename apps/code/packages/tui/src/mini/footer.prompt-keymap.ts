// Keymap layer registrations for the direct interactive prompt composer.
import type { KeyEvent, TextareaRenderable } from "@opentui/core"
import type { Accessor } from "solid-js"
import { Keymap } from "../context/keymap"
import type { MenuMode, PromptInput, PromptOption } from "./footer.prompt-view"
import type { RunDelivery } from "./types"

export function registerPromptKeymap(deps: {
  input: PromptInput
  getArea: () => TextareaRenderable | undefined
  shell: Accessor<boolean>
  setShellMode: (value: boolean) => void
  visible: Accessor<boolean>
  mode: Accessor<MenuMode>
  options: Accessor<PromptOption[]>
  selected: Accessor<number>
  moveMenu: (dir: -1 | 1) => void
  requestExit: () => boolean
  paste: (text?: string) => Promise<void>
  onSubmit: (delivery?: RunDelivery) => void
  openEditor: (inputValue?: { value?: string }) => Promise<void>
  historyCommand: (dir: -1 | 1, event: KeyEvent) => false | undefined
  cancelAutocomplete: () => void
  hide: () => void
  select: (item?: PromptOption, delivery?: RunDelivery) => void
  expand: () => void
}) {
  const baseBindingsEnabled = () => {
    const current = deps.input.view()
    if (current === "command") return false
    if (current === "skill") return false
    if (current === "model") return false
    if (current === "variant") return false
    if (current === "settings") return false
    if (current === "queued-menu") return false
    if (current === "subagent-menu") return false
    return true
  }

  Keymap.createLayer(() => ({
    enabled: baseBindingsEnabled(),
    commands: [
      {
        id: "prompt.clear",
        title: "Effacer l’invite ou quitter",
        group: "Prompt",
        run() {
          if (deps.requestExit()) return
          return false
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.input.prompt(),
    commands: [
      {
        id: "prompt.paste",
        title: "Coller",
        group: "Prompt",
        run: () => deps.paste(),
      },
      {
        id: "session.interrupt",
        title: "Interrompre la session",
        group: "Session",
        run() {
          if (deps.input.onInterrupt()) return
          return false
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    priority: 1,
    enabled: deps.input.prompt() && (!deps.visible() || deps.mode() === "slash"),
    commands: [
      {
        id: "prompt.queue",
        title: "Mettre l’invite en file",
        group: "Prompt",
        palette: true,
        run() {
          deps.onSubmit("queue")
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    priority: 1,
    enabled: deps.input.prompt() && !deps.visible(),
    commands: [
      {
        id: "prompt.editor",
        title: "Ouvrir l’éditeur",
        group: "Prompt",
        run() {
          void deps.openEditor()
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    priority: 1,
    enabled: deps.input.prompt() && !deps.visible(),
    commands: [
      {
        id: "prompt.history.previous",
        title: "Historique d’invite précédent",
        group: "Prompt",
        run(_input: string | undefined, event?: KeyEvent) {
          if (!event) return false
          return deps.historyCommand(-1, event)
        },
      },
      {
        id: "prompt.history.next",
        title: "Historique d’invite suivant",
        group: "Prompt",
        run(_input: string | undefined, event?: KeyEvent) {
          if (!event) return false
          return deps.historyCommand(1, event)
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.input.prompt() && !deps.visible(),
    commands: [
      {
        bind: "!",
        title: "Mode shell",
        group: "Prompt",
        run() {
          const area = deps.getArea()
          if (deps.shell()) return false
          if (!area || area.isDestroyed) return false
          if (area.cursorOffset !== 0) return false
          deps.setShellMode(true)
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.input.prompt() && deps.shell() && !deps.visible(),
    commands: [
      {
        bind: "escape",
        title: "Quitter le mode shell",
        group: "Prompt",
        run: () => deps.setShellMode(false),
      },
      {
        bind: "backspace",
        title: "Quitter le mode shell",
        group: "Prompt",
        run() {
          const area = deps.getArea()
          if (!area || area.isDestroyed) return false
          if (area.cursorOffset !== 0) return false
          deps.setShellMode(false)
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    enabled: deps.input.prompt() && deps.visible(),
    commands: [
      {
        id: "prompt.autocomplete.prev",
        title: "Élément précédent",
        group: "Autocomplétion",
        run: () => deps.moveMenu(-1),
      },
      {
        id: "prompt.autocomplete.next",
        title: "Élément suivant",
        group: "Autocomplétion",
        run: () => deps.moveMenu(1),
      },
      {
        id: "prompt.autocomplete.hide",
        title: "Masquer l’autocomplétion",
        group: "Autocomplétion",
        run: deps.cancelAutocomplete,
      },
      {
        id: "prompt.autocomplete.select",
        title: "Sélectionner l’élément",
        group: "Autocomplétion",
        run() {
          if (deps.mode() === "slash" && deps.options().length === 0) {
            deps.hide()
            return
          }
          deps.select()
        },
      },
      {
        id: "prompt.autocomplete.complete",
        title: "Compléter l’élément",
        group: "Autocomplétion",
        run() {
          if (deps.mode() === "slash" && deps.options().length === 0) {
            deps.hide()
            return
          }
          const item = deps.options()[deps.selected()]
          if (item?.kind === "mention" && item.directory) {
            deps.expand()
            return
          }
          deps.select()
        },
      },
    ],
  }))
}
