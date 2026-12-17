import { Show, type Component } from "solid-js"
import { formatMaiResetDate, type MaiAuthUsageSnapshot } from "./mai-auth-client"

/**
 * Formate le nom canonique du forfait mAI aligné sur le site et mAI Web.
 */
export function formatMaiTierLabel(tier: string | undefined | null): string {
  const normalized = (tier ?? "free").trim().toLowerCase()
  switch (normalized) {
    case "max":
      return "Max"
    case "pro":
      return "Pro"
    case "plus":
      return "Plus"
    default:
      return "Free"
  }
}

export function clampMaiPercent(value: number | undefined | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value)))
}

export function computeMaiPercent(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0
  if (!Number.isFinite(used) || used <= 0) return 0
  return clampMaiPercent((used / limit) * 100)
}

interface QuotaRowProps {
  readonly title: string
  readonly tierLabel: string
  readonly percent: number
  readonly resetLabel?: string | null
  readonly dangerAt?: number
  readonly warningAt?: number
  readonly compact?: boolean
}

const MaiQuotaRow: Component<QuotaRowProps> = (props) => {
  const pct = () => clampMaiPercent(props.percent)
  const danger = () => pct() >= (props.dangerAt ?? 90)
  const warning = () => !danger() && pct() >= (props.warningAt ?? 70)

  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-2 text-xs">
        <div class="flex min-w-0 items-center gap-2">
          <span class="truncate font-[530] text-v2-text-text-base">{props.title}</span>
          <span class="shrink-0 text-v2-text-text-muted">{props.tierLabel}</span>
        </div>
        <span
          class="shrink-0 tabular-nums font-[530]"
          classList={{
            "text-v2-state-fg-danger": danger(),
            "text-v2-state-fg-warning": warning(),
            "text-v2-text-text-base": !danger() && !warning(),
          }}
        >
          {pct()}% consommé
        </span>
      </div>
      <div
        class="w-full overflow-hidden rounded-full bg-v2-overlay-simple-overlay-hover"
        classList={{ "h-1.5": props.compact, "h-2": !props.compact }}
      >
        <div
          class="h-full rounded-full transition-[width]"
          classList={{
            "bg-v2-state-fg-danger": danger(),
            "bg-v2-state-fg-warning": warning(),
            "bg-v2-text-text-base": !danger() && !warning(),
          }}
          style={{ width: `${pct()}%` }}
        />
      </div>
      <Show when={props.resetLabel}>{(label) => <span class="text-xs text-v2-text-text-muted">{label()}</span>}</Show>
    </div>
  )
}

/**
 * Affiche l'utilisation IA, Images, Audio (et Stockage cloud si actif) en %
 * sous le même format que le site vitrine (`/site/account`) et mAI Web (`/settings`).
 */
export const MaiQuotaSections: Component<{
  readonly usage: MaiAuthUsageSnapshot
  readonly compact?: boolean
}> = (props) => {
  const tierLabel = () => `Forfait ${formatMaiTierLabel(props.usage.tier)}`
  const aiPercent = () =>
    typeof props.usage.ai?.percent === "number"
      ? props.usage.ai.percent
      : computeMaiPercent(props.usage.tokensUsed, props.usage.limit)

  const aiReset = () => formatMaiResetDate(props.usage.ai?.resetAt ?? props.usage.resetAt)
  const imagesReset = () => formatMaiResetDate(props.usage.images?.resetAt)
  const speechReset = () =>
    formatMaiResetDate(props.usage.speech?.resetAt ?? props.usage.ai?.resetAt ?? props.usage.resetAt)

  return (
    <div class="flex flex-col gap-3 border-t border-v2-border-border-muted pt-3">
      <MaiQuotaRow
        title="Utilisation de l'IA"
        tierLabel={tierLabel()}
        percent={aiPercent()}
        resetLabel={aiReset() ? `Réinitialisation hebdomadaire : ${aiReset()}` : null}
        compact={props.compact}
      />

      <MaiQuotaRow
        title={`Génération d'images (${props.usage.images?.usedToday ?? 0} / ${props.usage.images?.dailyLimit ?? 0})`}
        tierLabel={tierLabel()}
        percent={props.usage.images?.percent ?? 0}
        resetLabel={imagesReset() ? `Réinitialisation automatique : ${imagesReset()}` : "Réinitialisation quotidienne"}
        dangerAt={100}
        compact={props.compact}
      />

      <MaiQuotaRow
        title={`Audio & Synthèse vocale (${props.usage.speech?.requestsCount ?? 0} req${typeof props.usage.speech?.transcriptionDailyMinutesLimit === "number" ? ` · ${props.usage.speech.transcriptionDailyMinutesLimit} min/j` : ""})`}
        tierLabel={tierLabel()}
        percent={props.usage.speech?.percent ?? 0}
        resetLabel={speechReset() ? `Réinitialisation hebdomadaire : ${speechReset()}` : null}
        compact={props.compact}
      />

      <MaiQuotaRow
        title="Stockage cloud"
        tierLabel={`${props.usage.storage?.filesCount ?? 0} fichier${(props.usage.storage?.filesCount ?? 0) > 1 ? "s" : ""}`}
        percent={props.usage.storage?.percent ?? 0}
        dangerAt={props.usage.storage?.overLimit ? 0 : 90}
        compact={props.compact}
      />
    </div>
  )
}
