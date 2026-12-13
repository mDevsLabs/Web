import type { SessionStatsInfo } from "@mdevs/mai-client"
import { TokenUsage } from "@mdevs/mai-schema/token-usage"

export function statsMetrics(stats: SessionStatsInfo) {
  return [
    {
      label: "jetons",
      value: TokenUsage.total(stats.tokens),
    },
    { label: "meilleure série", value: stats.streak },
    { label: "jours actifs", value: stats.activeDays },
    { label: "sessions", value: stats.sessions },
  ]
}

export function statsNumber(value: number) {
  return new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}
