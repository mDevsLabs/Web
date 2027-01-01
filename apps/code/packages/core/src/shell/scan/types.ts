export type OpaqueReason =
  | "command-substitution"
  | "compound-command"
  | "dynamic-command-name"
  | "dynamic-execution"
  | "heredoc"
  | "invalid-redirect"
  | "invalid-structure"
  | "unsupported-escape"
  | "unterminated-escape"
  | "unterminated-quote"

export type Command = {
  resource: string
  words: string[]
  rawWords: string[]
  // Exclusive raw-token ends relative to resource, for source-shaped permission prefixes.
  wordEnds?: number[]
  statementHead?: true
  declaration?: true
  // Words before the first redirect when redirects appear between arguments.
  redirectWordCount?: number
  // Exclusive prefix end relative to resource for commandless or group redirects.
  redirectPrefixEnd?: number
}

// Opaque describes a parsing limitation, not a permission decision.
export type Result = { kind: "scanned"; commands: Command[] } | { kind: "opaque"; reason: OpaqueReason }

export type Opaque = { kind: "opaque"; reason: OpaqueReason }

export type BashResult = { kind: "scanned"; commands: Command[]; end: number } | Opaque

// Bash and Zsh name those shells. Posix covers sh, dash, and any other shell, and stays sound for Bash, Zsh, and
// Dash alike, so it is the default.
export type Dialect = "bash" | "zsh" | "posix"

// A word's cooked text, the literal text it decodes to apart from its expansions, and the literal text of its
// command substitutions' words, which stands in for their output.
export type BashText = { word: string; literal: string; output: string }

// Arithmetic text, a builtin operand that names or binds a variable now, or a value bound for later.
export type BashEvaluation = "arithmetic" | "binding" | "deferred"

export type BashHeredoc = {
  delimiter: string
  dashDelimiter?: string
  quoted: boolean
  tabs: boolean
  binding?: boolean
  owned?: true
  command?: Command
  start?: number
  end?: number
}

export type ScanBashFn = (
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  close?: ")" | "}" | "nofork",
  heredocs?: BashHeredoc[],
  outer?: BashText,
) => BashResult

// Shared across one scan: the work budget, the shell dialect, and whether a bound expansion reaches a variable sink.
export type BashContext = {
  remaining: number
  dialect: Dialect
  scanBash: ScanBashFn
  boundDollar?: boolean
  boundOpen?: boolean
  boundBracket?: boolean
  sinkBracket?: boolean
  variableSink?: boolean
  evalSink?: boolean
}

export const MAX_INPUT_LENGTH = 64 * 1024
export const MAX_SUBSTITUTION_DEPTH = 32

export function matchAt(regex: RegExp, input: string, index: number) {
  regex.lastIndex = index
  return regex.exec(input)
}

export function testAt(regex: RegExp, input: string, index: number) {
  regex.lastIndex = index
  return regex.test(input)
}
