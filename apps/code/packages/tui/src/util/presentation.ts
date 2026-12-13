import { logo, palette } from "../logo"

const reset = "\x1b[0m"
const bold = "\x1b[1m"
const dim = "\x1b[90m"

function hexToAnsiFg(hex: string): string {
  const clean = hex.replace("#", "")
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return `\x1b[38;2;${r};${g};${b}m`
}

function wordmark(pad = "") {
  const draw = (line: string, fg: string, shadow: string, bg: string, spectrum?: readonly string[]) =>
    [...line]
      .map((char, index) => {
        const cellFg = spectrum ? hexToAnsiFg(spectrum[Math.min(index, spectrum.length - 1)]!) : fg
        if (char === "_") return `${bg} ${reset}`
        if (char === "^") return `${cellFg}${bg}▀${reset}`
        if (char === "~") return `${shadow}▀${reset}`
        if (char === " ") return " "
        return `${cellFg}${char}${reset}`
      })
      .join("")

  return logo.left.map((line, index) => {
    const left = draw(line, dim, "\x1b[38;5;235m", "\x1b[48;5;235m", palette)
    const right = draw(logo.right[index] ?? "", reset, "\x1b[38;5;238m", "\x1b[48;5;238m")
    return `${pad}${left}  ${right}`
  })
}

export type SessionEpilogue = { readonly title: string; readonly sessionID?: string }

// Printed after the TUI closes.
export function epilogue(input: { readonly session?: SessionEpilogue; readonly updatedVersion?: string }) {
  if (!input.session && !input.updatedVersion) return
  const row = (label: string, value: string) => `  ${dim}${label.padEnd(10, " ")}${reset}${bold}${value}${reset}`
  return [
    ...wordmark("  "),
    "",
    ...(input.updatedVersion
      ? [
          `  ${dim}Exécuter ${reset}${bold}mai${reset}${dim} pour utiliser ${reset}${bold}${input.updatedVersion}${reset}`,
          "",
        ]
      : []),
    ...(input.session
      ? [row("Session", input.session.title), row("Continuer", `mai -s ${input.session.sessionID}`), ""]
      : []),
  ].join("\n")
}
