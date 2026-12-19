import { RGBA, TextAttributes } from "@opentui/core"
import { createSignal, For, type JSX } from "solid-js"
import { onAnimationTick, useTerminalDimensions } from "@opentui/solid"
import { useConfig } from "../config"
import { useTheme } from "../context/theme"
import { tint } from "../theme/color"
import { logo, monogram, palette } from "../logo"
import { computeLogoRevealColor, computeLogoShimmerColor, shouldAnimateTerminal } from "../ui/shimmer-wave"

export function Logo() {
  const theme = useTheme()
  const config = useConfig()
  const dimensions = useTerminalDimensions()
  const [phase, setPhase] = createSignal(0)
  const [reveal, setReveal] = createSignal(shouldAnimateTerminal(config.data.animations) ? 0 : 1)
  const animated = () => shouldAnimateTerminal(config.data.animations)

  onAnimationTick(
    () => (animated() ? 65 : undefined),
    (delta) => {
      setPhase((prev) => (prev + delta / 3200) % 1)
      if (reveal() < 1) setReveal((prev) => Math.min(1, prev + delta / 650))
    },
  )

  const renderLine = (
    line: string,
    rowIndex: number,
    fg: RGBA,
    bold: boolean,
    spectrum?: readonly string[],
  ): JSX.Element[] => {
    const isAnimated = animated()
    const currentPhase = phase()
    const attrs = bold ? TextAttributes.BOLD : undefined
    return Array.from(line).map((char, colIndex) => {
      const hex = spectrum?.length ? spectrum[Math.min(colIndex, spectrum.length - 1)] : undefined
      const cellBase = hex ? RGBA.fromHex(hex) : fg
      const shadow = tint(theme.background.base, cellBase, 0.25)
      const revealedBase = computeLogoRevealColor({
        base: cellBase,
        backdrop: theme.background.base,
        col: colIndex,
        row: rowIndex,
        totalCols: Math.max(1, line.length),
        revealProgress: reveal(),
        animated: isAnimated,
      })
      const lit =
        char === " "
          ? revealedBase
          : computeLogoShimmerColor({
              base: revealedBase,
              col: colIndex,
              row: rowIndex,
              phase: currentPhase,
              animated: isAnimated && reveal() >= 1,
              strength: bold ? 0.5 : 0.35,
            })
      if (char === "_") {
        return (
          <text fg={lit} bg={shadow} attributes={attrs} selectable={false}>
            {" "}
          </text>
        )
      }
      if (char === "^") {
        return (
          <text fg={lit} bg={shadow} attributes={attrs} selectable={false}>
            ▀
          </text>
        )
      }
      if (char === "~") {
        return (
          <text fg={shadow} attributes={attrs} selectable={false}>
            ▀
          </text>
        )
      }
      if (char === ",") {
        return (
          <text fg={shadow} attributes={attrs} selectable={false}>
            ▄
          </text>
        )
      }
      return (
        <text fg={lit} attributes={attrs} selectable={false}>
          {char}
        </text>
      )
    })
  }

  const emblemPalette = (width: number) =>
    Array.from({ length: width }, (_, index) => {
      const stop = width <= 1 ? 0 : Math.round((index * (palette.length - 1)) / (width - 1))
      return palette[stop]!
    })

  return (
    <box>
      {dimensions().height < 12 ? null : dimensions().width < 22 ? (
        <For each={monogram}>
          {(line, index) => (
            <box flexDirection="row">
              {renderLine(line, index(), theme.text.base, true, emblemPalette(line.length))}
            </box>
          )}
        </For>
      ) : dimensions().width < 64 ? (
        <box alignItems="center" gap={0}>
          <For each={logo.left}>
            {(line, index) => (
              <box flexDirection="row">{renderLine(line, index(), theme.text.base, true, palette)}</box>
            )}
          </For>
          <For each={logo.right}>
            {(line, index) => <box flexDirection="row">{renderLine(line, index(), theme.text.base, true)}</box>}
          </For>
        </box>
      ) : (
        <For each={logo.left}>
          {(line, index) => (
            <box flexDirection="row" gap={2}>
              <box flexDirection="row">{renderLine(line, index(), theme.text.base, true, palette)}</box>
              <box flexDirection="row">{renderLine(logo.right[index()] ?? "", index(), theme.text.base, true)}</box>
            </box>
          )}
        </For>
      )}
    </box>
  )
}
