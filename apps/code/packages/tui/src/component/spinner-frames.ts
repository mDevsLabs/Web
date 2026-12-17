export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
export const PULSE_FRAMES = ["▫", "▪", "■", "▪"]
export const ORBIT_FRAMES = ["◐", "◓", "◑", "◒"]
export const WAVE_FRAMES = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█", "▇", "▆", "▅", "▄", "▃", "▂"]
export const PRISM_FRAMES = ["◇", "◈", "◆", "◈"]
export const SPARKLE_FRAMES = ["✦", "✧", "⋆", "✦", "⋆", "✧"]
export const BOUNCE_FRAMES = ["⠁", "⠂", "⠄", "⡀", "⢀", "⠠", "⠐", "⠈"]
export const BLOCKS_FRAMES = ["▖", "▘", "▝", "▗"]

export type SpinnerStyle = "braille" | "pulse" | "orbit" | "wave" | "prism" | "sparkle" | "bounce" | "blocks"

export function pickSpinnerFrames(style: SpinnerStyle = "braille"): readonly string[] {
  switch (style) {
    case "pulse":
      return PULSE_FRAMES
    case "orbit":
      return ORBIT_FRAMES
    case "wave":
      return WAVE_FRAMES
    case "prism":
      return PRISM_FRAMES
    case "sparkle":
      return SPARKLE_FRAMES
    case "bounce":
      return BOUNCE_FRAMES
    case "blocks":
      return BLOCKS_FRAMES
    default:
      return SPINNER_FRAMES
  }
}
