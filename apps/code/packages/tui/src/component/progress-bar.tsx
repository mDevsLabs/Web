/** @jsxImportSource @opentui/solid */
import { createEffect, createMemo, For } from "solid-js"
import { useConfig } from "../config"
import { useTheme } from "../context/theme"
import { tint } from "../theme/color"
import { createAnimatable, spring } from "../ui/animation"
import { computeLogoShimmerColor, shouldAnimateTerminal } from "../ui/shimmer-wave"

const SUBCELL_BLOCKS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉", "█"] as const

export function formatProgressCells(input: { readonly ratio: number; readonly width: number }): {
  readonly full: number
  readonly partial: string
  readonly empty: number
  readonly clampedRatio: number
} {
  const width = Math.max(4, Math.floor(input.width))
  const clampedRatio = Math.max(0, Math.min(1, Number.isFinite(input.ratio) ? input.ratio : 0))
  const units = clampedRatio * width * 8
  const fullUnits = Math.floor(units)
  const full = Math.floor(fullUnits / 8)
  const remainder = fullUnits % 8
  const partial = full < width && remainder > 0 ? SUBCELL_BLOCKS[remainder]! : ""
  const empty = Math.max(0, width - full - (partial ? 1 : 0))
  return { full, partial, empty, clampedRatio }
}

export function ProgressBar(props: {
  readonly value: number
  readonly max?: number
  readonly width?: number
  readonly label?: string
  readonly showPercent?: boolean
  readonly tone?: "accent" | "success" | "warning" | "error"
  readonly shimmer?: boolean
}) {
  const theme = useTheme()
  const config = useConfig()
  const animated = () => shouldAnimateTerminal(config.data.animations)
  const max = () => (props.max && props.max > 0 ? props.max : 100)
  const targetRatio = () => Math.max(0, Math.min(1, props.value / max()))

  const anim = createAnimatable(
    { ratio: animated() ? 0 : targetRatio() },
    {
      transition: spring({ visualDuration: 0.45 }),
      enabled: animated,
    },
  )

  createEffect(() => {
    anim.animate({ ratio: targetRatio() })
  })

  const activeRatio = () => (animated() ? anim.value().ratio : targetRatio())
  const width = () => props.width ?? 22
  const cells = createMemo(() => formatProgressCells({ ratio: activeRatio(), width: width() }))

  const barColor = () => {
    const tone = props.tone ?? "accent"
    if (tone === "success") return theme.text.feedback.success.base
    if (tone === "warning") return theme.text.feedback.warning.base
    if (tone === "error") return theme.text.feedback.error.base
    return theme.text.action.primary.base
  }

  const percent = () => Math.round(cells().clampedRatio * 100)
  const filledGlyphs = createMemo(() => [
    ...Array.from({ length: cells().full }, () => "█"),
    ...(cells().partial ? [cells().partial] : []),
  ])

  return (
    <box flexDirection="row" gap={1}>
      {props.label ? (
        <text fg={theme.text.muted} wrapMode="none">
          {props.label}
        </text>
      ) : null}
      <box flexDirection="row">
        <For each={filledGlyphs()}>
          {(glyph, index) => (
            <text
              fg={
                props.shimmer
                  ? computeLogoShimmerColor({
                      base: barColor(),
                      col: index(),
                      row: 0,
                      phase: (activeRatio() * 3 + index() * 0.08) % 1,
                      animated: animated(),
                      strength: 0.35,
                    })
                  : barColor()
              }
              selectable={false}
            >
              {glyph}
            </text>
          )}
        </For>
        {cells().empty > 0 ? (
          <text fg={tint(theme.background.base, theme.text.muted, 0.35)} selectable={false}>
            {"░".repeat(cells().empty)}
          </text>
        ) : null}
      </box>
      {props.showPercent !== false ? (
        <text fg={theme.text.base} wrapMode="none">
          {`${String(percent()).padStart(3)}%`}
        </text>
      ) : null}
    </box>
  )
}
