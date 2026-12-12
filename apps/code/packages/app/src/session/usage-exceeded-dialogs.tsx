import { useWorkspaceLocation } from "@/workspaces/location"
import { Persist, persisted } from "@/runtime/persistence/storage"
import type { SessionStepFailed } from "@mdevs/mai-client/promise"
import { onCleanup } from "solid-js"
import { Schema } from "effect"
import { Persistence } from "@/runtime/persistence/schema"
import { useSessionLayout } from "./session-layout"
import { useDialog, useI18n } from "@mdevs/mai-ui/context"
import { DialogUsageExceeded } from "@/providers/connect/usage-exceeded"
import type { ModelSelection } from "@/providers/models/selection"

const MAI_LIMIT_LAST_SEEN_AT = "go_upsell_last_seen_at"
const MAI_LIMIT_DONT_SHOW = "go_upsell_dont_show"
const MAI_LIMIT_WINDOW = 86_400_000
const MAX_RETRY_AFTER_MS = 45 * 86_400_000

export function limitResetAt(created: number, retryAfterMs: number | undefined) {
  if (
    retryAfterMs === undefined ||
    !Number.isFinite(retryAfterMs) ||
    retryAfterMs < 0 ||
    retryAfterMs > MAX_RETRY_AFTER_MS ||
    !Number.isFinite(created)
  )
    return undefined

  const at = created + retryAfterMs
  if (Number.isNaN(new Date(at).getTime())) return undefined
  return at
}

export function formatLimitReset(locale: string, created: number, retryAfterMs: number | undefined) {
  const at = limitResetAt(created, retryAfterMs)
  if (at === undefined) return undefined
  const now = Date.now()
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString() && at - now < MAI_LIMIT_WINDOW
  return new Intl.DateTimeFormat(
    locale,
    sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
  ).format(at)
}

export const GoUpsellState = Persistence.struct({
  [MAI_LIMIT_LAST_SEEN_AT]: Schema.NullOr(Schema.Finite),
  [MAI_LIMIT_DONT_SHOW]: Schema.NullOr(Schema.Finite),
})

export function useUsageExceededDialogs(input?: {
  selection?: () => ModelSelection | undefined
  onDone?: () => void
}) {
  const sdk = useWorkspaceLocation()
  const dialog = useDialog()
  const { params } = useSessionLayout()
  const { locale } = useI18n()

  const [limitState, setLimitState, initPromise, ready] = persisted(Persist.global("go-upsell"), GoUpsellState, {
    [MAI_LIMIT_LAST_SEEN_AT]: null,
    [MAI_LIMIT_DONT_SHOW]: null,
  })

  const showMaiLimitDialog = (evt: SessionStepFailed) => {
    if (evt.data.sessionID !== params.id || dialog.active) return
    const seen = limitState[MAI_LIMIT_LAST_SEEN_AT]
    if (seen && Date.now() - seen < MAI_LIMIT_WINDOW) return
    if (limitState[MAI_LIMIT_DONT_SHOW]) return

    setLimitState(MAI_LIMIT_LAST_SEEN_AT, Date.now())
    const reset = formatLimitReset(locale(), evt.created, evt.data.error.retryAfterMs)

    dialog.show(() => (
      <DialogUsageExceeded
        title="Quota hebdomadaire mAI atteint"
        description={
          reset
            ? `Votre quota hebdomadaire de jetons mAI est épuisé. Réinitialisation prévue le ${reset}.`
            : "Votre quota hebdomadaire de jetons mAI est épuisé."
        }
        actionLabel="Voir les forfaits mAI"
        link="https://mai-officiel.vercel.app/pricing"
        onClose={(dontShowAgain) => {
          if (dontShowAgain) {
            setLimitState(MAI_LIMIT_DONT_SHOW, Date.now())
            return
          }
          void import("@/providers/connect/dialog").then((x) => {
            void dialog.show(() => (
              <x.DialogConnectProvider
                directory={sdk().directory}
                standalone
                selection={input?.selection?.()}
                onDone={input?.onDone}
              />
            ))
          })
        }}
      />
    ))
  }

  onCleanup(
    sdk().event.on("session.step.failed", (evt) => {
      if (evt.data.sessionID !== params.id || dialog.active) return
      const error = evt.data.error
      if (error.type !== "provider.free-limit") return
      if (ready()) showMaiLimitDialog(evt)
      else if (initPromise instanceof Promise) void initPromise.then(() => showMaiLimitDialog(evt))
    }),
  )
}
