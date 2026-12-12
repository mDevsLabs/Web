export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
export const PULSE_FRAMES = ["▫", "▪", "■", "▪"]
export const ORBIT_FRAMES = ["◐", "◓", "◑", "◒"]
export const WAVE_FRAMES = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█", "▇", "▆", "▅", "▄", "▃", "▂"]

export type SpinnerStyle = "braille" | "pulse" | "orbit" | "wave"

export function pickSpinnerFrames(style: SpinnerStyle = "braille"): readonly string[] {
  switch (style) {
    case "pulse":
      return PULSE_FRAMES
    case "orbit":
      return ORBIT_FRAMES
    case "wave":
      return WAVE_FRAMES
    default:
      return SPINNER_FRAMES
  }
}
