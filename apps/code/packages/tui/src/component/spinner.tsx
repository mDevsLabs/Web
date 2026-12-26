import { createSignal, Show } from "solid-js"
import { useTheme } from "../context/theme"
import { useConfig } from "../config"
import { onAnimationTick, type JSX } from "@opentui/solid"
import type { RGBA } from "@opentui/core"
import "./spinner-renderable"
import { pickSpinnerFrames, type SpinnerStyle } from "./spinner-frames"
import { ShimmerText } from "./shimmer-text"

export { SPINNER_FRAMES, pickSpinnerFrames, type SpinnerStyle } from "./spinner-frames"

export function Spinner(props: { children?: JSX.Element; color?: RGBA; shimmer?: RGBA; style?: SpinnerStyle }) {
  const theme = useTheme()
  const config = useConfig().data
  const color = () => props.color ?? theme.text.muted
  const frames = () => [...pickSpinnerFrames(props.style ?? config.spinner_style ?? "braille")]
  const [frame, setFrame] = createSignal(0)
  // The Solid hook is not bound to a node's draw: hidden with visible={false} it keeps ticking. Mount under <Show>.
  onAnimationTick(
    () => ((config.animations ?? true) && props.shimmer ? 1000 / 80 : undefined),
    (_deltaTime, ticks) => setFrame((value) => (value + ticks) % frames().length),
  )
  // A bare spinner beside a long sibling shrinks to a fractional width that rounds to 0, so the
  // glyph paints on top of the row gap. Only a labeled spinner may shrink (to wrap its text).
  return (
    <Show
      when={config.animations ?? true}
      fallback={<text fg={color()}>{props.children ? <>⋯ {props.children}</> : "⋯"}</text>}
    >
      <Show
        when={props.shimmer}
        fallback={
          <box flexDirection="row" gap={1} flexShrink={props.children ? 1 : 0}>
            <box flexShrink={0}>
              <spinner frames={frames()} interval={80} color={color()} />
            </box>
            <Show when={props.children}>
              <text fg={color()}>{props.children}</text>
            </Show>
          </box>
        }
      >
        {(shimmer) => (
          <ShimmerText fg={color()} shimmer={shimmer()}>
            {frames()[frame() % frames().length]} {props.children}
          </ShimmerText>
        )}
      </Show>
    </Show>
  )
}
