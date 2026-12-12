import { createSignal, onCleanup, Show } from "solid-js"
import { Schema } from "effect"
import { Button } from "@mdevs/mai-ui/button"
import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import { useWorkspaceLocation } from "@/workspaces/location"
import type { ModelSelection } from "@/providers/models/selection"
import { limitResetAt } from "../usage-exceeded-dialogs"

const FALLBACK_RESET_MS = 3_600_000

const FreeLimitState = Persistence.struct({ resetAt: Schema.NullOr(Schema.Finite) })

export function useFreeLimit(paid: () => boolean) {
  const location = useWorkspaceLocation()
  const [state, setState] = persisted(Persist.global("free-limit"), FreeLimitState, { resetAt: null })
  const [now, setNow] = createSignal(Date.now())

  onCleanup(
    location().event.on("session.step.failed", (event) => {
      if (event.data.error.type !== "provider.free-limit") return
      setState(
        "resetAt",
        limitResetAt(event.created, event.data.error.retryAfterMs) ?? event.created + FALLBACK_RESET_MS,
      )
    }),
  )

  const resetAt = () => state.resetAt
  const timer = setInterval(() => setNow(Date.now()), 30_000)
  onCleanup(() => clearInterval(timer))

  return {
    resetAt,
    active: () => {
      const at = resetAt()
      return !paid() && at !== null && at > now()
    },
  }
}

export function SessionFreeLimitPanel(props: { resetAt: number | null; selection: () => ModelSelection | undefined }) {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()
  const location = useWorkspaceLocation()

  const reset = () => {
    const at = props.resetAt
    if (at === null) return
    const sameDay = new Date(at).toDateString() === new Date().toDateString()
    return new Intl.DateTimeFormat(
      language.locale(),
      sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" },
    ).format(at)
  }

  const openMaiAccount = () => {
    void import("@/providers/connect/dialog").then((x) => {
      void dialog.show(() => (
        <x.DialogConnectProvider
          directory={location().directory}
          selection={props.selection()}
          standalone
        />
      ))
    })
  }

  return (
    <div
      data-component="session-free-limit"
      role="status"
      class="flex flex-col gap-4 rounded-xl bg-v2-background-bg-base p-2 [[data-color-scheme=dark]_&]:bg-v2-background-bg-layer-01 shadow-[var(--v2-elevation-raised)] [font-family:var(--v2-font-family-sans)]"
    >
      <div class="flex flex-col gap-0.5 ps-1.5 pe-1 pt-1">
        <div class="text-[13px] font-[530] leading-[var(--line-height-base)] text-v2-text-text-base">
          Quota hebdomadaire mAI atteint
        </div>
        <div class="text-[13px] font-[440] leading-[var(--line-height-base)] text-v2-text-text-muted [font-variant-numeric:tabular-nums]">
          <Show when={reset()} fallback="Votre quota mAI est épuisé pour cette période.">
            {(time) => `Réinitialisation prévue le ${time()}.`}
          </Show>
        </div>
      </div>
      <div class="flex items-center justify-end gap-1.5">
        <Button
          data-action="session-free-limit-subscribe"
          type="button"
          size="normal"
          variant="ghost"
          class="![font-weight:530]"
          onClick={() => platform.openExternal("https://mai-officiel.vercel.app/pricing")}
        >
          Voir les forfaits mAI
        </Button>
        <Button
          data-action="session-free-limit-connect"
          type="button"
          size="normal"
          variant="submit"
          class="![font-weight:530]"
          onClick={openMaiAccount}
        >
          Compte mAI
        </Button>
      </div>
    </div>
  )
}
