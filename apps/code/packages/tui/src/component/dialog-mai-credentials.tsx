import { createSignal } from "solid-js"
import type { useDialog } from "../ui/dialog"
import { DialogPrompt } from "../ui/dialog-prompt"

export type MaiCredentialFieldPrompt = {
  readonly key: string
  readonly label: string
  readonly description?: string
  readonly placeholder?: string
  readonly required?: boolean
  readonly secret?: boolean
}

/**
 * Enchaîne la saisie séquentielle des jetons/identifiants mAI Web via `DialogPrompt`
 * (masquage automatique des champs secrets, validation requise et retour vers la liste).
 */
export function openMaiCredentialWizard(input: {
  readonly dialog: ReturnType<typeof useDialog>
  readonly title: string
  readonly subtitle?: string
  readonly fields: readonly MaiCredentialFieldPrompt[]
  readonly onComplete: (values: Record<string, string>) => Promise<void>
  readonly onCancel: () => void
}) {
  const { dialog, fields, title, subtitle, onComplete, onCancel } = input
  if (fields.length === 0) {
    void onComplete({})
    return
  }

  const collected: Record<string, string> = {}

  const showStep = (index: number) => {
    const field = fields[index]!
    const isLast = index === fields.length - 1
    dialog.replace(() => {
      const [busy, setBusy] = createSignal(false)
      const [error, setError] = createSignal<string | undefined>()
      const stepHint = fields.length > 1 ? ` (${index + 1}/${fields.length})` : ""
      const detail = [subtitle, field.description].filter(Boolean).join(" — ")

      return (
        <DialogPrompt
          title={`${title}${stepHint} · ${field.label}`}
          subtitle={detail || undefined}
          placeholder={field.placeholder ?? (field.required === false ? "Optionnel (Entrée pour passer)" : undefined)}
          secret={field.secret !== false}
          busy={busy()}
          busyText="Chiffrement et enregistrement sur mAI Web…"
          error={error()}
          validate={(raw) => {
            if (field.required && !raw.trim()) {
              return `Le champ « ${field.label} » est obligatoire.`
            }
            return undefined
          }}
          onCancel={onCancel}
          onConfirm={(raw) => {
            const trimmed = raw.trim()
            if (trimmed) collected[field.key] = trimmed
            if (!isLast) {
              showStep(index + 1)
              return
            }
            setBusy(true)
            setError(undefined)
            void onComplete(collected).catch((cause) => {
              setBusy(false)
              setError(cause instanceof Error ? cause.message : "Enregistrement impossible.")
            })
          }}
        />
      )
    })
  }

  showStep(0)
}
