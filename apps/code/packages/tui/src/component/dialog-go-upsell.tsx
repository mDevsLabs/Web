import { RGBA } from "@opentui/core"
import { useTheme } from "../context/theme"
import { DialogFooter, DialogHeader, DialogLayout, useDialog } from "../ui/dialog"
import { DialogIntegration } from "./dialog-integration"
import { createSignal } from "solid-js"
import { Keymap } from "../context/keymap"

export const GO_URL = "https://mai-officiel.vercel.app/pricing"

export function waitForGoUpsellConnect() {
  return Promise.resolve()
}

const ACTIONS = ["fermer", "ne_plus_afficher", "compte"] as const
type Action = (typeof ACTIONS)[number]

/**
 * Fenêtre affichée lorsque le quota hebdomadaire mAI est atteint dans la TUI.
 * Remplace l'ancien écran MaiCode Go : aucun upsell ni fournisseur tiers.
 */
export function DialogGoUpsell(props: {
  reset?: string
  canContinue?: () => boolean
  onSubscribe: () => void
  onDontShowAgain: () => void
}) {
  const dialog = useDialog()
  const theme = useTheme().surface("dialog")
  const [selected, setSelected] = createSignal<Action>("compte")
  const primary = () => theme.background.action.primary.focused

  const run = (action: Action) => {
    if (action === "compte") {
      dialog.replace(() => <DialogIntegration onConnected={() => props.onSubscribe()} />)
      return
    }
    if (action === "ne_plus_afficher") props.onDontShowAgain()
    dialog.clear()
  }

  const step = (by: number) =>
    setSelected((value) => ACTIONS[(ACTIONS.indexOf(value) + by + ACTIONS.length) % ACTIONS.length]!)

  Keymap.createLayer(() => ({
    mode: "modal",
    commands: [
      { bind: "return", title: "Valider l'option", group: "Dialog", run: () => run(selected()) },
      { bind: "left", title: "Option précédente", group: "Dialog", run: () => step(-1) },
      { bind: "up", title: "Option précédente", group: "Dialog", run: () => step(-1) },
      { bind: "right", title: "Option suivante", group: "Dialog", run: () => step(1) },
      { bind: "down", title: "Option suivante", group: "Dialog", run: () => step(1) },
    ],
  }))

  const button = (action: Action, label: string) => (
    <box
      paddingLeft={2}
      paddingRight={2}
      backgroundColor={selected() === action ? primary() : RGBA.fromInts(0, 0, 0, 0)}
      onMouseOver={() => setSelected(action)}
      onMouseUp={() => run(action)}
    >
      <text fg={selected() === action ? theme.text.base : theme.text.muted}>{label}</text>
    </box>
  )

  return (
    <DialogLayout
      header={<DialogHeader title="Quota hebdomadaire mAI atteint" />}
      legacyFooter={<DialogFooter actions={{ secondary: [{ title: "fermer", key: "esc" }] }} />}
    >
      <box gap={1}>
        <text fg={theme.text.muted}>
          {props.reset
            ? `Votre quota mAI est épuisé pour la période en cours (réinitialisation : ${props.reset}).`
            : "Votre quota hebdomadaire mAI est épuisé pour la période en cours."}
        </text>
        <box flexDirection="row" gap={2} paddingTop={1}>
          {button("compte", "Compte mAI")}
          {button("ne_plus_afficher", "Ne plus afficher")}
          {button("fermer", "Fermer")}
        </box>
      </box>
    </DialogLayout>
  )
}
