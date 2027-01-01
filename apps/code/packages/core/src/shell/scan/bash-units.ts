import {
  type BashContext,
  type BashEvaluation,
  type BashHeredoc,
  type BashText,
  type Command,
  type Dialect,
  MAX_SUBSTITUTION_DEPTH,
  type Opaque,
  matchAt,
  testAt,
} from "./types.js"

const BASH_ARITHMETIC_COMPARISONS = new Set(["-eq", "-ne", "-lt", "-le", "-gt", "-ge"])
const BASH_EXPANSION_RE = /\$(?:\\.|\\\n)*[({]|`/
const BASH_ESCAPE_RE = /\\(?:x[\da-fA-F]{1,2}|[0-7]{1,3}|u[\da-fA-F]{1,4}|U[\da-fA-F]{1,8})/
export const BRACE_CLOSE_AHEAD_RE = /(?:\\\n)*(?:[ \t\n;&|()<>]|$)/y
const NOFORK_OPEN_RE = /\$\{(?:\\\n)*(?:[ \t\n]|\|)/y
// Zsh flags that neither evaluate nor glob a value; s and j take an argument between repeated delimiters.
const ZSH_SAFE_FLAGS_RE = /\$\{\((?:[@AaBbCcDEfFikLMmNnOopPqStUuVvWwXZz0-]|q[+]|[js]([^({[<\\])(?:(?!\1)[^)])*\1)*\)/y
const ZSH_QUOTED_FLAG_ARG_RE = /[js]([^({[<\\])(?:(?!\1)[^)])*\1/g
const ZSH_GLOB_MODIFIER_RE = /(?:[\^=~#+]|\\\n)*~/y
// Trailing Zsh glob qualifiers without code execution (e, +cmd), delimiters (f, u, g, P), modifiers (:), or math expressions.
export const ZSH_GLOB_QUALIFIER_RE =
  /\((?:[/F.@=*rwxAIERWsStUG^MTNDn-]|[oO][nLlamcdN]|[amc][Mwhmsd]?[-+]?\d+|L[kKmMpPgGtT]?[-+]?\d+|[lY][-+]?\d+|\[[-+]?\d+(?:,[-+]?\d+)?\]|,)+\)(?=(?:\\\n)*(?:[ \t\n;&|<>)]|$))/y
const ZSH_SUBSCRIPT_RE = /\$(?:[\^=+~#]|\\\n)*(?:[A-Za-z_](?:[A-Za-z0-9_]|\\\n)*|[@*#?$!0-9-])(?:\\\n)*\[/y
const LINE_CONTINUATION_RE = /(?:\\\n)*/y
const PARAMETER_PREFIX_RE = /(?:\\\n)*(?:\([^)]*\))?(?:[!#^=+~]|\\\n)*/y
const PARAMETER_NAME_RE = /(?:[A-Za-z_](?:[A-Za-z0-9_]|\\\n)*|\d(?:\d|\\\n)*|[@*#?$!-])(?:\\\n)*/y
const PARAMETER_PROMPT_RE = /@(?:\\\n)*[EP](?:\\\n)*\}/y
const BASH_ANSI_ESCAPES: Record<string, string> = {
  a: "\x07",
  b: "\b",
  e: "\x1b",
  E: "\x1b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "?": "?",
}

// Word text is unquoted. Quoted text follows double-quote rules. Arithmetic text, including subscripts,
// expands like double-quoted text while its matcher still lets a backslash escape any character.
type BashTextMode = "word" | "quoted" | "arithmetic"

type BashSpan = { open?: string; close?: string; reject: string; mode: Exclude<BashTextMode, "word"> }

export const BASH_SPANS = {
  double: { close: '"', reject: "", mode: "quoted" },
  heredoc: { reject: "", mode: "quoted" },
  // Bash rereads `((...))` it cannot parse as arithmetic, such as text with a comment, as nested subshells.
  arithmetic: { open: "(", close: ")", reject: ";#}", mode: "arithmetic" },
  forArithmetic: { open: "(", close: ")", reject: "#}", mode: "arithmetic" },
  bracketArithmetic: { close: "]", reject: ";|&<>()[\n'\"\\#", mode: "arithmetic" },
  subscript: { open: "[", close: "]", reject: '"}', mode: "arithmetic" },
  quotedSubscript: { open: "[", close: "]", reject: '"', mode: "quoted" },
  // Dash splits an assignment subscript at blanks and operators, so Bash and Zsh assignments diverge.
  assignmentSubscript: { open: "[", close: "]", reject: " \t\n\r\v\f;&|<>()", mode: "arithmetic" },
  // Single quotes are literal here in some shells and quoting in others, so reject what either reading
  // would parse structurally and scan the contents for expansions. Inside a double-quoted parameter, Zsh and
  // Dash read them literally even within subscripts and arithmetic, where `"` and `}` would end the parameter.
  arithmeticQuote: { close: "'", reject: '()[];"}', mode: "quoted" },
  arithmeticDouble: { close: '"', reject: "()[];}", mode: "quoted" },
  parameterQuote: { close: "'", reject: '"}[]', mode: "quoted" },
} satisfies Record<string, BashSpan>

// Scans one quoting or expansion unit at index into commands, appending its text when given a sink.
// Returns the unit's last index, or undefined when the character is ordinary text.
export function scanBashUnit(
  input: string,
  index: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  mode: BashTextMode,
  allowBracket: boolean,
  text?: BashText,
): number | Opaque | undefined {
  const char = input[index]
  const next = input[index + 1] ?? "\0"
  if (char === "\\") {
    if (mode === "quoted" && !'$`"\\\n'.includes(next)) return undefined
    if (text && next !== "\n") bashAppend(text, input.slice(index + 1, index + 2))
    return index + 1
  }
  if (char === "$" && context.dialect !== "bash" && zshEvaluates(input, index))
    return { kind: "opaque", reason: "dynamic-execution" }
  if (
    char === "$" &&
    context.dialect !== "bash" &&
    (mode === "word" || mode === "quoted") &&
    testAt(ZSH_SUBSCRIPT_RE, input, index)
  ) {
    const bracket = ZSH_SUBSCRIPT_RE.lastIndex
    const subscript = bashText()
    const span = mode === "quoted" ? BASH_SPANS.quotedSubscript : BASH_SPANS.subscript
    const end = scanBashSubscript(input, bracket, depth, context, commands, span, subscript)
    if (typeof end === "object") return end
    if (text) text.word += `${input.slice(index, bracket)}${subscript.word}]`
    return end
  }
  const opener =
    char === "$"
      ? bashOperator(input, index, ["$$", "$((", "$(", "${", "$[", "$'", '$"'])
      : mode === "word" && (char === "<" || char === ">")
        ? bashOperator(input, index, [`${char}(`])
        : undefined
  if (typeof opener === "object") return opener
  if (opener === "$$") {
    const quoteStart = matchAt(LINE_CONTINUATION_RE, input, index + 2) ? LINE_CONTINUATION_RE.lastIndex : index + 2
    if (input[quoteStart] === "'") {
      const nextQuote = input.indexOf("'", quoteStart + 1)
      if (nextQuote < 0) return { kind: "opaque", reason: "unterminated-quote" }
      // Zsh and Bash 3.2 inside ${...} can parse $$'...' with ANSI-C escapes while Bash 5/Dash treat $$ as PID.
      if (input.slice(quoteStart + 1, nextQuote).includes("\\") && input.includes("'", nextQuote + 1))
        return { kind: "opaque", reason: "unterminated-quote" }
    }
    if (text) text.word += "$$"
    return index + 1
  }
  if (mode === "word" && opener === "$'") {
    const quote = bashAnsiQuote(input, index + 1, context.dialect)
    if ("reason" in quote) return quote
    const firstQuote = input.indexOf("'", index + 2)
    // Dash does not support $'...' and closes the single-quoted span at the first `'`, even after `\`.
    if (
      quote.end !== firstQuote &&
      ((context.dialect !== "bash" && index >= 2 && input[index - 2] === "$") ||
        (context.dialect === "posix" &&
          (input.indexOf("'", firstQuote + 1) < quote.end || /[#"\n]|\\'/.test(input.slice(firstQuote + 1)))))
    )
      return { kind: "opaque", reason: "unterminated-quote" }
    if (text) bashAppend(text, quote.value)
    return quote.end
  }
  if (mode === "arithmetic" && opener === "$'") {
    const quote = bashAnsiQuote(input, index + 1, context.dialect)
    if ("reason" in quote || quote.end !== input.indexOf("'", index + 2) || /[()[\];"}]/.test(quote.value))
      return { kind: "opaque", reason: "invalid-structure" }
    if (text) bashAppend(text, quote.value)
    return scanBashSpan(input, index + 2, depth, context, commands, BASH_SPANS.arithmeticQuote, allowBracket, text)
  }
  if (mode === "word" && char === "'") {
    const end = input.indexOf("'", index + 1)
    if (end < 0) return { kind: "opaque", reason: "unterminated-quote" }
    if (text) bashAppend(text, input.slice(index + 1, end))
    return end
  }
  if (mode === "arithmetic" && char === "'")
    return scanBashSpan(input, index + 1, depth, context, commands, BASH_SPANS.arithmeticQuote, allowBracket, text)
  if (mode === "word" && opener === '$"')
    return scanBashSpan(input, index + 2, depth, context, commands, BASH_SPANS.double, allowBracket, text)
  if (mode !== "quoted" && char === '"') {
    const span = mode === "arithmetic" ? BASH_SPANS.arithmeticDouble : BASH_SPANS.double
    return scanBashSpan(input, index + 1, depth, context, commands, span, allowBracket, text)
  }
  const end =
    opener === "<(" || opener === ">("
      ? scanBashNested(input, index + 2, depth, context, commands, ")")
      : (opener && opener !== "$'" && opener !== '$"') || char === "`"
        ? scanBashDollarOrBacktick(input, index, depth, context, commands, mode !== "word", allowBracket, text)
        : undefined
  if (end === undefined && char === "$" && /[A-Za-z_0-9@*#?$!-]/.test(next)) {
    if (text) text.word += "$"
    return index
  }
  if (text && typeof end === "number") text.word += input.slice(index, end + 1)
  return end
}

// Zsh flag groups such as ${(e)name} evaluate a value, and a modifier run with ~, such as $^~name or
// ${(f)~name}, globs it, which can run glob qualifier code.
function zshEvaluates(input: string, index: number) {
  let at = index + 1
  if (input.startsWith("{\\\n", at)) return true
  if (input[at] === "{" && input[at + 1] === "(") {
    if (!testAt(ZSH_SAFE_FLAGS_RE, input, index)) return true
    at = ZSH_SAFE_FLAGS_RE.lastIndex
  }
  if (input[at] === "{") at++
  return testAt(ZSH_GLOB_MODIFIER_RE, input, at)
}

export function bashAppend(text: BashText, value: string) {
  text.word += value
  text.literal += value
}

// Arithmetic evaluation expands `name[subscript]` again, so a literal expansion in text the shell evaluates as
// arithmetic can run: (( )), $(( )), $[ ], subscripts, ${name:offset:length}, let operands, and the arithmetic
// operands of [[ ]]. Builtins that name or bind a variable from an operand evaluate its subscript, so a literal
// expansion there runs when the operand also has a bracket; a command substitution's words stand in for the
// output it supplies. Values bound for later, such as assignment values, array elements, for lists, and
// here-strings, reach arithmetic or subscript evaluation when a variable sink appears in the command.
// A parameter's words count as its value. Text that reaches arithmetic only at runtime, through the
// environment, a function argument, or the output a command substitution supplies to a later binding, remains
// out of reach.
export function bashEvaluatesExpansion(text: BashText, evaluation: BashEvaluation, context: BashContext) {
  const combined = `${text.literal} ${text.output}`
  const hasExpansion = BASH_EXPANSION_RE.test(combined)
  // Escapes reach the value through $'...' or a substitution's printf, echo -e, or tr.
  const hasEscape = BASH_ESCAPE_RE.test(combined)
  if (hasExpansion || hasEscape || /[$`]/.test(text.literal)) context.boundDollar = true
  if (hasExpansion || hasEscape || /[({`]/.test(text.literal)) context.boundOpen = true
  // A substitution's output can hold `[` that the script never spells (printf '\x5b', tr, base64 -d).
  if (hasExpansion || hasEscape || text.output.trim() || combined.includes("[")) context.boundBracket = true
  if (evaluation === "deferred") return false
  if (text.word.includes("[") || combined.includes("[")) context.sinkBracket = true
  if (
    evaluation === "arithmetic"
      ? /[A-Za-z_]|(?:\$(?![?#!-]|\$(?!\[)))/.test(text.word)
      : text.word.includes("$") || combined.includes("[")
  )
    context.variableSink = true
  if (evaluation === "arithmetic") return hasExpansion
  return combined.includes("[") && hasExpansion
}

export function bashText(): BashText {
  return { word: "", literal: "", output: "" }
}

// Scans a subscript after its `[`; indexed arrays evaluate it as arithmetic.
export function scanBashSubscript(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  span: BashSpan = BASH_SPANS.subscript,
  text = bashText(),
): number | Opaque {
  const end = scanBashSpan(input, start, depth, context, commands, span, false, text)
  if (typeof end === "number") {
    context.sinkBracket = true
    if (bashEvaluatesExpansion(text, "arithmetic", context)) return { kind: "opaque", reason: "dynamic-execution" }
  }
  return end
}

// Scans to the span's unnested close character and returns its index; a span without one runs to the end.
export function scanBashSpan(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  span: BashSpan,
  allowBracket: boolean,
  text?: BashText,
): number | Opaque {
  let nesting = 0
  for (let index = start; index < input.length; index++) {
    if (--context.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    const char = input[index]
    if (char === span.close && !nesting) return index
    // A `#` after a digit is a base prefix, and after `$` the parameter $#.
    if (span.reject.includes(char) && !(char === "#" && /[\d$]/.test(input[index - 1] ?? "")))
      return { kind: "opaque", reason: "invalid-structure" }
    if (char === span.open && ++nesting + depth > MAX_SUBSTITUTION_DEPTH)
      return { kind: "opaque", reason: "invalid-structure" }
    if (char === span.close) nesting--
    const unit =
      char === span.open || char === span.close
        ? undefined
        : scanBashUnit(input, index, depth, context, commands, span.mode, allowBracket, text)
    if (typeof unit === "object") return unit
    if (unit !== undefined) index = unit
    else if (char === "\\" && (input[index + 1] === span.open || input[index + 1] === span.close)) {
      if (text) bashAppend(text, input.slice(index, index + 2))
      index++
    } else if (text) bashAppend(text, char)
  }
  return span.close ? { kind: "opaque", reason: "unterminated-quote" } : input.length
}

// Scans a nested list such as a command or process substitution and returns its closing index.
export function scanBashNested(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  close: ")" | "nofork",
  text?: BashText,
): number | Opaque {
  const nested = context.scanBash(input, start, depth + 1, context, close, undefined, text)
  if (nested.kind === "opaque") return nested
  commands.push(...nested.commands)
  return nested.end
}

// Returns the first listed operator at index. Shells disagree about operators split by line continuations.
export function bashOperator(input: string, index: number, operators: string[]): string | Opaque | undefined {
  let text = ""
  for (let cursor = index; text.length < 3 && cursor < input.length; cursor++) {
    if (input.startsWith("\\\n", cursor)) cursor++
    else text += input[cursor]
  }
  const operator = operators.find((candidate) => text.startsWith(candidate))
  if (operator && !input.startsWith(operator, index)) return { kind: "opaque", reason: "invalid-structure" }
  return operator
}

function scanBashDollarOrBacktick(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  quoted: boolean,
  allowBracket: boolean,
  text?: BashText,
): number | Opaque {
  if (depth >= MAX_SUBSTITUTION_DEPTH) return { kind: "opaque", reason: "command-substitution" }
  if (input[start] === "`") return scanBashBacktick(input, start, depth + 1, context, commands, quoted, text)
  if (input.startsWith("$((", start)) {
    const end = scanBashArithmetic(input, start + 3, depth + 1, context, commands, BASH_SPANS.arithmetic)
    if (end !== undefined) return end
  }
  if (input.startsWith("$(", start)) return scanBashNested(input, start + 2, depth, context, commands, ")", text)
  const nofork = matchAt(NOFORK_OPEN_RE, input, start)
  if (nofork) return scanBashNested(input, start + nofork[0].length, depth, context, commands, "nofork", text)
  if (input.startsWith("${", start)) {
    // Literal text in parameter words reaches the enclosing word's value.
    const parameter = bashText()
    const end = scanBashParameter(input, start + 2, depth + 1, context, commands, quoted, parameter)
    // ${!name} and Zsh ${(P)name} evaluate the subscript in the referenced name.
    const indirect =
      /^(?:\\\n)*!/.test(input.slice(start + 2)) ||
      (context.dialect !== "bash" &&
        input[start + 2] === "(" &&
        testAt(ZSH_SAFE_FLAGS_RE, input, start) &&
        input
          .slice(start + 3, ZSH_SAFE_FLAGS_RE.lastIndex - 1)
          .replace(ZSH_QUOTED_FLAG_ARG_RE, "")
          .includes("P"))
    if (indirect) {
      context.variableSink = true
      if (bashEvaluatesExpansion(parameter, "binding", context)) return { kind: "opaque", reason: "dynamic-execution" }
    }
    if (text) {
      text.literal += parameter.literal
      text.output += parameter.output
    }
    return end
  }
  // Dash leaves `$[` literal, which splits words differently; Bash and Zsh always read arithmetic.
  if (!allowBracket && context.dialect === "posix") return { kind: "opaque", reason: "command-substitution" }
  const expression = bashText()
  const end = scanBashSpan(
    input,
    start + 2,
    depth + 1,
    context,
    commands,
    BASH_SPANS.bracketArithmetic,
    true,
    expression,
  )
  if (typeof end === "number" && bashEvaluatesExpansion(expression, "arithmetic", context))
    return { kind: "opaque", reason: "dynamic-execution" }
  return end
}

// Scans the text of ((...)) after its opening parentheses. Returns undefined when the text closes with a single
// parenthesis, which makes it a nested subshell instead.
export function scanBashArithmetic(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  span: BashSpan,
): number | Opaque | undefined {
  const arithmetic: Command[] = []
  const text = bashText()
  const end = scanBashSpan(input, start, depth, context, arithmetic, span, true, text)
  if (typeof end === "object") return { kind: "opaque", reason: "invalid-structure" }
  const close = bashOperator(input, end, ["))"])
  if (typeof close === "object") return close
  if (!close) return undefined
  if (bashEvaluatesExpansion(text, "arithmetic", context)) return { kind: "opaque", reason: "dynamic-execution" }
  commands.push(...arithmetic)
  return end + 1
}

function scanBashBacktick(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  quoted: boolean,
  text?: BashText,
): number | Opaque {
  let source = ""
  for (let index = start + 1; index < input.length; index++) {
    if (--context.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    if (input[index] === "`") {
      const inner = context.scanBash(source, 0, depth, context, undefined, undefined, text)
      if (inner.kind === "opaque") return { kind: "opaque", reason: "command-substitution" }
      commands.push(...inner.commands)
      return index
    }
    const next = input[index + 1] ?? "\0"
    if (input[index] === "\\" && ("$`\\\n".includes(next) || (quoted && next === '"'))) {
      index++
      if (next !== "\n") source += next
      continue
    }
    source += input[index]
  }
  return { kind: "opaque", reason: "command-substitution" }
}

function scanBashParameter(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  quoted: boolean,
  text: BashText,
): number | Opaque {
  const nameStart = matchAt(PARAMETER_PREFIX_RE, input, start) ? PARAMETER_PREFIX_RE.lastIndex : start
  // The operands of ${name:offset:length} are arithmetic, and ${name:=word} or ${name=word} binds a variable.
  let colon = testAt(PARAMETER_NAME_RE, input, nameStart) ? PARAMETER_NAME_RE.lastIndex : -1
  const name = colon > nameStart ? input.slice(nameStart, colon).replace(/\\\n/g, "") : ""
  if (
    context.dialect !== "bash" &&
    (/^(?:READ)?NULLCMD$/.test(name) ||
      (/^(?:(?:dis_)?(?:functions|[gs]?aliases)|options|commands)$/.test(name) && "[=:".includes(input[colon] ?? "")))
  )
    return { kind: "opaque", reason: "dynamic-execution" }
  if (name === "PS4") context.evalSink = true
  let evaluation: BashEvaluation | undefined
  let wordOffset = 0
  let literalOffset = 0
  for (let index = start; index < input.length; index++) {
    if (--context.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    const char = input[index]
    if (char === "}") {
      if (
        evaluation &&
        bashEvaluatesExpansion(
          { word: text.word.slice(wordOffset), literal: text.literal.slice(literalOffset), output: text.output },
          evaluation,
          context,
        )
      )
        return { kind: "opaque", reason: "dynamic-execution" }
      return index
    }
    if (index === colon && !evaluation) {
      if (char === ":" && !"-=?+".includes(input[index + 1] ?? "")) evaluation = "arithmetic"
      if (char === "=" || (char === ":" && input[index + 1] === "=")) evaluation = "deferred"
      if (evaluation) {
        wordOffset = text.word.length
        literalOffset = text.literal.length
      }
    }
    // Bash ${name@P} evaluates the value as prompt text.
    if (char === "@") {
      if (testAt(PARAMETER_PROMPT_RE, input, index)) return { kind: "opaque", reason: "dynamic-execution" }
    }
    // Zsh globs an unquoted parameter's words, where a parenthesized group can be a glob qualifier.
    if (!quoted && context.dialect !== "bash" && char === "(" && index > start)
      return { kind: "opaque", reason: "dynamic-execution" }
    if (quoted && char === "'" && input[index - 1] === "$") {
      const ansi = bashAnsiQuote(input, index, context.dialect)
      if ("reason" in ansi) return ansi
      text.literal += ansi.value
    }
    const subscript = index === colon && char === "["
    const unit = subscript
      ? scanBashSubscript(input, index + 1, depth, context, commands)
      : quoted && char === "'"
        ? scanBashSpan(input, index + 1, depth, context, commands, BASH_SPANS.parameterQuote, false, text)
        : quoted && char === '"'
          ? scanBashSpan(input, index + 1, depth, context, commands, BASH_SPANS.double, false, text)
          : scanBashUnit(input, index, depth, context, commands, quoted ? "quoted" : "word", false, text)
    if (typeof unit === "object") return unit
    // Bash 3.2 ends a double-quoted parameter at an unquoted `}` inside `$(...)`.
    if (quoted && unit !== undefined && input.startsWith("$(", index) && input.slice(index, unit + 1).includes("}"))
      return { kind: "opaque", reason: "command-substitution" }
    if (subscript || (index === nameStart && input.startsWith("${", index) && unit !== undefined)) {
      colon = matchAt(LINE_CONTINUATION_RE, input, Number(unit) + 1) ? LINE_CONTINUATION_RE.lastIndex : Number(unit) + 1
    }
    if (unit !== undefined) index = unit
    else bashAppend(text, char)
  }
  return { kind: "opaque", reason: "command-substitution" }
}

export function scanBashConditional(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
): number | Opaque {
  const words: BashText[] = []
  let text = bashText()
  let wordStarted = false
  let hasWord = false
  let parenDepth = 0
  let patternParenDepth = 0
  const flushWord = () => {
    if (!hasWord) return
    words.push(text)
    text = bashText()
    hasWord = false
  }
  for (let index = start; index < input.length; index++) {
    if (--context.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    const char = input[index]
    if (char === "\\" && input[index + 1] === "\n") {
      index++
      continue
    }
    if (!wordStarted) flushWord()
    const close = !wordStarted && char === "]" ? bashOperator(input, index, ["]]"]) : undefined
    if (typeof close === "object") return close
    if (close) {
      if (testAt(BRACE_CLOSE_AHEAD_RE, input, index + 2)) {
        if (parenDepth !== 0) return { kind: "opaque", reason: "invalid-structure" }
        // -v names a variable, -t in Zsh evaluates the descriptor, and arithmetic comparisons evaluate both operands.
        const evaluated = words.some(
          (word, at) =>
            (words[at - 1]?.word === "-v" && bashEvaluatesExpansion(word, "binding", context)) ||
            (((context.dialect !== "bash" && words[at - 1]?.word === "-t") ||
              BASH_ARITHMETIC_COMPARISONS.has(words[at - 1]?.word ?? "") ||
              BASH_ARITHMETIC_COMPARISONS.has(words[at + 1]?.word ?? "")) &&
              bashEvaluatesExpansion(word, "arithmetic", context)),
        )
        if (evaluated) return { kind: "opaque", reason: "dynamic-execution" }
        return index + 1
      }
    }
    if (!wordStarted && char === "#") {
      const newline = input.indexOf("\n", index)
      if (newline < 0) return { kind: "opaque", reason: "invalid-structure" }
      index = newline
      continue
    }
    if (char === " " || char === "\t" || char === "\n") {
      if (!patternParenDepth) wordStarted = false
      continue
    }
    if (char === ";") return { kind: "opaque", reason: "invalid-structure" }
    if (char === "(" || char === ")") {
      if (char === ")" && parenDepth === 0) return { kind: "opaque", reason: "invalid-structure" }
      const inPattern =
        patternParenDepth > 0 || (char === "(" && ["=", "==", "!=", "=~"].includes(words.at(-1)?.word ?? ""))
      parenDepth += char === "(" ? 1 : -1
      if (inPattern) {
        patternParenDepth += char === "(" ? 1 : -1
        wordStarted = true
        hasWord = true
        bashAppend(text, char)
        continue
      }
      flushWord()
      words.push({ word: char, literal: "", output: "" })
      wordStarted = false
      continue
    }
    const unit = scanBashUnit(input, index, depth, context, commands, "word", true, text)
    if (typeof unit === "object") return unit
    if (unit !== undefined) index = unit
    if (unit === undefined && !patternParenDepth && "&|<>".includes(char)) {
      flushWord()
      words.push({ word: char, literal: "", output: "" })
      wordStarted = false
      continue
    }
    wordStarted = true
    hasWord = true
    if (unit === undefined) bashAppend(text, char)
  }
  return { kind: "opaque", reason: "invalid-structure" }
}

export function scanBashArrayOrPattern(
  input: string,
  start: number,
  depth: number,
  context: BashContext,
  commands: Command[],
  mode: "array" | "pattern",
): number | Opaque {
  if (depth > MAX_SUBSTITUTION_DEPTH) return { kind: "opaque", reason: "command-substitution" }
  // Array elements bind variables, so their decoded text is a subscript sink.
  const text = mode === "array" ? bashText() : undefined
  let wordStarted = false
  for (let index = start + 1; index < input.length; index++) {
    if (--context.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    const char = input[index]
    if (char === "\\" && input[index + 1] === "\n") {
      index++
      continue
    }
    if (text && (char === ")" || char === " " || char === "\t" || char === "\n")) {
      bashEvaluatesExpansion(text, "deferred", context)
      text.literal = ""
      text.output = ""
    }
    if (char === ")") return index
    if (mode === "array" && !wordStarted && char === "#") {
      const newline = input.indexOf("\n", index)
      if (newline < 0) return { kind: "opaque", reason: "command-substitution" }
      index = newline
      continue
    }
    if (char === " " || char === "\t" || (mode === "array" && char === "\n")) {
      wordStarted = false
      continue
    }
    if (
      mode === "array" &&
      wordStarted &&
      char === "(" &&
      context.dialect === "zsh" &&
      testAt(ZSH_GLOB_QUALIFIER_RE, input, index)
    ) {
      const end = ZSH_GLOB_QUALIFIER_RE.lastIndex - 1
      if (text) text.literal += input.slice(index, end + 1)
      index = end
      continue
    }
    // Array elements are globbed, where a parenthesized group can be a Zsh glob qualifier.
    if (char === "\n" || char === ";" || char === "&" || (mode === "array" && "|(".includes(char)))
      return { kind: "opaque", reason: "command-substitution" }
    wordStarted = true
    const unit =
      mode === "array" && char === "=" && input[index + 1] === "("
        ? scanBashNested(input, index + 2, depth, context, commands, ")")
        : char === "("
          ? scanBashArrayOrPattern(input, index, depth + 1, context, commands, mode)
          : char === "["
            ? scanBashSubscript(input, index + 1, depth, context, commands)
            : scanBashUnit(input, index, depth, context, commands, "word", false, text)
    if (typeof unit === "object") return unit
    if (unit !== undefined) index = unit
    else if (text) text.literal += char
  }
  return { kind: "opaque", reason: "command-substitution" }
}

function bashAnsiQuote(
  input: string,
  start: number,
  dialect: Dialect,
  allowUnicode = true,
): { value: string; end: number } | Opaque {
  let value = ""
  for (let index = start + 1; index < input.length; index++) {
    if (input[index] === "'") return { value, end: index }
    if (input[index] !== "\\") {
      value += input[index]
      continue
    }
    const escaped = input[++index]
    if (escaped === undefined) break
    if (escaped in BASH_ANSI_ESCAPES) {
      value += BASH_ANSI_ESCAPES[escaped]
      continue
    }
    const digits =
      escaped === "x"
        ? /^[\da-fA-F]{1,2}/.exec(input.slice(index + 1, index + 3))?.[0]
        : allowUnicode && escaped === "u"
          ? /^[\da-fA-F]{1,4}/.exec(input.slice(index + 1, index + 5))?.[0]
          : allowUnicode && escaped === "U"
            ? /^[\da-fA-F]{1,8}/.exec(input.slice(index + 1, index + 9))?.[0]
            : /[0-7]/.test(escaped)
              ? /^[0-7]{1,3}/.exec(input.slice(index, index + 3))?.[0]
              : undefined
    if (digits) {
      const octal = /[0-7]/.test(escaped)
      const point = parseInt(digits, octal ? 8 : 16)
      if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff))
        return { kind: "opaque", reason: "unsupported-escape" }
      value += String.fromCodePoint(point)
      index += digits.length - (octal ? 1 : 0)
      continue
    }
    // Bash keeps the backslash of an unknown escape and Zsh drops it, so Posix, which covers both, can't know the value.
    // Bash 3.2 and 5 decode \c control escapes differently, and \u or \U stay rejected where Unicode is. Zsh reads \C and \M as key escapes, and \x, \u or \U
    // without digits as NUL.
    if (
      dialect === "posix" ||
      (dialect === "bash" && (escaped === "c" || (!allowUnicode && /[uU]/.test(escaped)))) ||
      (dialect === "zsh" && /[CMxuU]/.test(escaped))
    )
      return { kind: "opaque", reason: "unsupported-escape" }
    value += dialect === "bash" ? `\\${escaped}` : escaped
  }
  return { kind: "opaque", reason: "unterminated-quote" }
}

export function bashHeredocDelimiter(
  input: string,
  start: number,
  tabs: boolean,
  dialect: Dialect,
): (BashHeredoc & { end: number }) | undefined {
  let delimiter = ""
  let dashDelimiter: string | undefined
  let quoted = false
  let quote: "'" | '"' | undefined
  let end = start
  let started = false
  for (let index = start; index < input.length; index++) {
    const char = input[index]
    if (!started && /[ \t]/.test(char)) continue
    if (!started && char === "#") return
    if (!quote && /[ \t\n;&|()<>]/.test(char))
      return started ? { delimiter, dashDelimiter, quoted, tabs, end } : undefined
    if (!quote && char === "$" && input.startsWith("\\\n", index + 1)) return
    // Dash retains $ in $'...' heredoc delimiters while Bash and Zsh strip $.
    if (!quote && input.startsWith("$'", index)) {
      const literal = bashAnsiQuote(input, index + 1, dialect, false)
      if ("reason" in literal || literal.end !== input.indexOf("'", index + 2)) return
      dashDelimiter = `${dashDelimiter ?? delimiter}$${input.slice(index + 2, literal.end)}`
      delimiter += literal.value
      quoted = true
      started = true
      index = literal.end
      end = index
      continue
    }
    // Bash strips $ from $"..." heredoc delimiters while Zsh and Dash retain $.
    if (!quote && input.startsWith('$"', index)) return
    if (char === quote) {
      quote = undefined
      end = index
      continue
    }
    if (char === "\\" && quote !== "'") {
      const next = input[index + 1]
      if (next === undefined) return
      if (next === "\n") {
        index++
        continue
      }
      // Double quotes only remove escapes for shell-special characters.
      if (!quote || '$`"\\'.includes(next)) {
        quoted = true
        started = true
        const escaped = input[++index]
        if (dashDelimiter !== undefined) dashDelimiter += escaped
        delimiter += escaped
        end = index
        continue
      }
    }
    if (!quote && (char === "'" || char === '"')) {
      quote = char
      quoted = true
      started = true
      end = index
      continue
    }
    if (dashDelimiter !== undefined) dashDelimiter += char
    delimiter += char
    started = true
    end = index
  }
  if (started && !quote) return { delimiter, dashDelimiter, quoted, tabs, end }
}

export function bashHeredoc(
  input: string,
  start: number,
  delimiter: { delimiter: string; dashDelimiter?: string; tabs: boolean; quoted: boolean },
) {
  const bodyStart = start
  let lineStart = start
  let line = ""
  // Backslashes ending the joined line; an odd count continues it.
  let backslashes = 0
  for (let index = start; index <= input.length; index++) {
    if (index < input.length && input[index] !== "\n") continue
    const text =
      delimiter.tabs && start === lineStart ? input.slice(start, index).replace(/^\t+/, "") : input.slice(start, index)
    let run = 0
    while (text[text.length - 1 - run] === "\\") run++
    backslashes = run === text.length ? backslashes + run : run
    const continued = !delimiter.quoted && backslashes % 2 === 1 && index < input.length
    const maxLength = Math.max(delimiter.delimiter.length, delimiter.dashDelimiter?.length ?? 0)
    // Joined lines only grow, so text past the delimiter's length cannot change the comparison.
    if (line.length <= maxLength) line += continued ? text.slice(0, -1) : text
    if (continued) {
      backslashes--
      start = index + 1
      continue
    }
    if (delimiter.dashDelimiter !== undefined && line === delimiter.dashDelimiter) return
    if (line === delimiter.delimiter) {
      // Dash does not join backslash-continued delimiter lines; fail closed if a physical delimiter follows.
      if (start > lineStart && input.slice(index + 1).includes(delimiter.delimiter)) return
      return { source: input.slice(bodyStart, lineStart), end: index }
    }
    line = ""
    backslashes = 0
    start = index + 1
    lineStart = start
  }
}
