import {
  type BashResult,
  type Command,
  MAX_INPUT_LENGTH,
  MAX_SUBSTITUTION_DEPTH,
  type OpaqueReason,
  type Result,
  matchAt,
  testAt,
} from "./types.js"

const POWERSHELL_STOP_PARSING_RE = /--%(?=$|[\s;|&(){}])/y
const POWERSHELL_PARAMETER_COLON_RE = /^-[\p{L}\p{Nl}_?][\p{L}\p{Nl}\d_?-]*:$/u
const POWERSHELL_MERGE_REDIRECT_RE = /\d>&/y
const POWERSHELL_LABEL_RE = /:[A-Za-z_]\w*(?=\s*(?:while|for|foreach|do|switch)(?=$|[\s&(),;{|}]))/iy
const POWERSHELL_KEYWORD_RE = /[A-Za-z]+(?=$|[\s&(),;{|}])/y
const POWERSHELL_FOREACH_RE = /foreach\s*\(/isy
const POWERSHELL_PARAM_RE = /param\s*\(/isy
const POWERSHELL_IN_RE = /in(?=$|[\s&(),;{|}])/iy
const POWERSHELL_AT_OPENER_RE = /[({'"\p{L}\p{Nl}\d_?]/uy
const POWERSHELL_INDEXABLE_VAR_RE = /(?::[\p{L}\p{Nl}\d_?]+|[\p{L}\p{Nl}\d_][\p{L}\p{Nl}\d_?]*)/uy
const POWERSHELL_HERE_HEADER_RE = /@['"][^\S\r\n]*(?:\r\n|\r|\n)/y
const POWERSHELL_UNICODE_ESCAPE_RE = /u\{([0-9a-f]{1,6})\}/iy
const POWERSHELL_EXPRESSION_RE =
  /(?:!*(?:\+\+|--|[+-])?\$(?:\{|(?:\?|\$|\^)(?=$|[\s;|&(){},#>])|:[\p{L}\p{Nl}\d_?]+|[\p{L}\p{Nl}\d_][\p{L}\p{Nl}\d_?]*(?::[\p{L}\p{Nl}\d_?]+)?)|!(?![\p{L}\p{Nl}_.\d])|\+(?![=\p{L}\p{Nl}_.\d])|--(?!=)|-(?![=\p{L}\p{Nl}\d_?.])|,(?!\s*$)|!*[+-]?(?:0[xX][\da-fA-F]+|0[bB][01]+|(?:\d+(?:\.(?!\.)\d*|(?!\.(?!\.)))|\.\d+)(?:[eE][+-]?\d+)?)(?:[dDlLnN]|[uU][sSyYlL]?|[sSyY])?(?:[kKmMgGtTpP][bB])?(?=$|[\s!#%&()*+,\-/.;<=>\]|{}])|-(?:not|bnot|join|[ic]?split)(?![\p{L}\p{Nl}]))/iuy

const POWERSHELL_ESCAPES: Record<string, string> = {
  "0": "\0",
  a: "\x07",
  b: "\b",
  e: "\x1b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
}

export function scanPowerShell(input: string): Result {
  if (input.length > MAX_INPUT_LENGTH) return { kind: "opaque", reason: "invalid-structure" }
  // PowerShell's Unicode quotes, dashes, and whitespace differ from JavaScript's token rules.
  if (/[\0\u0085\u2013-\u2015\u2018-\u201e\ufeff]/.test(input)) return { kind: "opaque", reason: "invalid-structure" }
  const result = scanPowerShellList(input, 0, 0, { remaining: MAX_INPUT_LENGTH * MAX_SUBSTITUTION_DEPTH })
  if (result.kind === "opaque") return result
  return { kind: "scanned", commands: result.commands }
}

type PowerShellClause = "member" | "block" | "if" | "try" | "clause" | "switch" | "paren" | "do" | undefined

function scanPowerShellList(
  input: string,
  start: number,
  depth: number,
  budget: { remaining: number },
  close?: ")" | "}" | "]",
  hash: boolean | "clause" | "switch" = false,
  skipped?: ReadonlySet<number>,
): BashResult {
  if (depth >= MAX_SUBSTITUTION_DEPTH || budget.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
  const commands: Command[] = []
  const nestedCommands: Command[] = []
  const words: string[] = []
  const rawWords: string[] = []
  const wordEnds: number[] = []
  const initialExpression = hash === true || hash === "clause"
  const initialClause: PowerShellClause = hash === "clause" || hash === "switch" ? "member" : undefined
  let segment = start
  let word = ""
  let started = false
  let wordStart = start
  let quote: "'" | '"' | undefined
  let standalone = false
  let expression = initialExpression
  let clause: PowerShellClause = initialClause
  let after: "do" | "if" | "try" | undefined
  let indexable: false | "variable" | "closed" | "member" = false
  let memberChainStart: number | undefined
  let hasMemberAccess = false
  let hasFileRedirect = false
  let stopParsing = false
  let commandEnd = start
  let statementHead = true
  let invalid = false
  let redirectTarget = false
  let dangling = false
  let invocation = false

  const previousWord = () => (started ? word : (words.at(-1) ?? ""))
  const afterMemberOperator = () => indexable === "member" && /[.:]$/.test(previousWord())
  const resetMember = () => {
    indexable = false
    memberChainStart = undefined
    hasMemberAccess = false
  }
  const finishWord = (end: number) => {
    if (!started) return
    // Generic tokens can spell stop-parsing with escapes or embedded quotes; literal strings cannot.
    if (
      word === "--%" &&
      words.length > 0 &&
      !expression &&
      !clause &&
      !redirectTarget &&
      !/['"]/.test(input[wordStart]) &&
      !rawWords.at(-1)?.endsWith(",") &&
      !POWERSHELL_PARAMETER_COLON_RE.test(rawWords.at(-1) ?? "")
    )
      stopParsing = true
    if (!redirectTarget) {
      if (!words.length && !invocation) segment = wordStart
      words.push(word)
      rawWords.push(input.slice(wordStart, end))
      wordEnds.push(end)
      dangling = false
    }
    commandEnd = end
    redirectTarget = false
    word = ""
    started = false
  }
  const finishCommand = (end: number, required = false) => {
    finishWord(end)
    if (words.length && ((!expression && !clause) || hasFileRedirect))
      commands.push({
        resource: input.slice(segment, commandEnd).trimEnd(),
        words: [...words],
        rawWords: [...rawWords],
        wordEnds: wordEnds.map((value) => value - segment),
        ...(statementHead && !invocation && !expression && !clause ? { statementHead: true as const } : {}),
      })
    else if (
      (!expression && !clause && invocation) ||
      (required && !words.length && !nestedCommands.length) ||
      (clause !== undefined && clause !== "member")
    )
      invalid = true
    if (redirectTarget) invalid = true
    commands.push(...nestedCommands.splice(0))
    words.length = 0
    rawWords.length = 0
    wordEnds.length = 0
    redirectTarget = false
    hasFileRedirect = false
    invocation = false
    expression = initialExpression
    clause = initialClause
    after = undefined
    resetMember()
    stopParsing = false
  }

  let index = start
  for (; index < input.length; index++) {
    if (--budget.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    if (skipped?.has(index)) continue
    const char = input[index]
    const inExpression = expression && !redirectTarget
    const atBoundary = !started || (!inExpression && word.endsWith(","))
    if (!started) wordStart = index
    if (stopParsing) {
      const stop = powerShellStopParsing(input, index, skipped)
      const text = input.slice(index, stop).trim()
      if (text) {
        wordStart = index + input.slice(index, stop).search(/\S/)
        word = text
        started = true
        finishWord(wordStart + text.length)
      }
      stopParsing = false
      index = stop - 1
      continue
    }
    if (quote) {
      let nextQuote = index + 1
      while (skipped?.has(nextQuote)) nextQuote++
      if (char === quote && input[nextQuote] === quote) {
        word += quote
        index = nextQuote
      } else if (char === quote) {
        quote = undefined
        if (standalone) {
          finishWord(index + 1)
          indexable = "closed"
        }
      } else if (quote === '"' && char === "`") {
        const escape = powerShellEscape(input, index, false, skipped)
        if (!escape) return { kind: "opaque", reason: "unterminated-escape" }
        word += escape.value
        index = escape.end
      } else if (quote === '"' && char === "$" && input[index + 1] === "{") {
        const end = powerShellBracedVariable(input, index, skipped)
        if (end === undefined) return { kind: "opaque", reason: "invalid-structure" }
        word += input.slice(index, end + 1)
        index = end
      } else if (quote === '"' && char === "$" && input[index + 1] === "(") {
        const sub = powerShellSubExpression(input, index + 2, false, budget, skipped)
        if (!sub) return { kind: "opaque", reason: "invalid-structure" }
        const result = scanPowerShellList(input, index + 2, depth + 1, budget, ")", false, sub.skipped)
        if (result.kind === "opaque") return result
        nestedCommands.push(...result.commands)
        const end = sub.rawEnd !== undefined && sub.rawEnd > result.end ? sub.rawEnd : result.end
        word += input.slice(index, end + 1)
        index = end
      } else word += char
      continue
    }
    if (char === "'" || char === '"') {
      if (!started && words.length === 0 && !invocation) expression = true
      quote = char
      const dynamicMember = afterMemberOperator()
      standalone = atBoundary || (expression && !redirectTarget) || dynamicMember
      if (dynamicMember) hasMemberAccess = true
      else if (standalone) {
        memberChainStart = index
        hasMemberAccess = false
      } else resetMember()
      started = true
      continue
    }
    if (char === "`") {
      const escape = powerShellEscape(input, index, atBoundary || inExpression, skipped)
      if (!escape) return { kind: "opaque", reason: "unterminated-escape" }
      const rawSpace = /\s/.test(input[index + 1] ?? "")
      if ((inExpression || atBoundary) && started && rawSpace) finishWord(index)
      // At a token boundary escaped whitespace is trivia, not a new argument.
      else if (!atBoundary || !rawSpace) {
        started = true
        if (!(indexable === "member" && /[\p{L}\p{Nl}\d_]/u.test(escape.value))) resetMember()
        word += escape.value
      }
      index = escape.end
      continue
    }
    if (
      !started &&
      words.length > 0 &&
      !expression &&
      !clause &&
      !redirectTarget &&
      testAt(POWERSHELL_STOP_PARSING_RE, input, index)
    ) {
      word = "--%"
      started = true
      finishWord(index + 3)
      index += 2
      continue
    }
    if (char === "<" && input[index + 1] === "#" && (atBoundary || inExpression || indexable === "member")) {
      const memberOperator = afterMemberOperator()
      if (started) finishWord(index)
      const end = input.indexOf("#>", index + 2)
      if (end < 0) return { kind: "opaque", reason: "invalid-structure" }
      if (!memberOperator) resetMember()
      index = end + 1
      continue
    }
    if (
      char === "#" &&
      (atBoundary ||
        indexable === "member" ||
        (inExpression && !(close === "]" && /^[\p{L}\p{Nl}_][\p{L}\p{Nl}\d_.#+`\\]*$/u.test(word))))
    ) {
      const prev = previousWord()
      const memberOperator = afterMemberOperator()
      if ((clause && clause !== "member") || prev.endsWith(",") || memberOperator) finishWord(index)
      else if (words.length || started || invocation) finishCommand(index)
      statementHead = !dangling
      const endings = [input.indexOf("\n", index), input.indexOf("\r", index)].filter((ending) => ending >= 0)
      const newline = endings.length > 0 ? Math.min(...endings) : -1
      if (newline === -1) {
        index = input.length
        break
      }
      index = input[newline] === "\r" && input[newline + 1] === "\n" ? newline + 1 : newline
      continue
    }
    if (inExpression && started && (char === ">" || (char === "*" && input[index + 1] === ">"))) finishWord(index)
    const redirect =
      !started &&
      (char === ">" ||
        char === "*" ||
        (/\d/.test(char) && (words.length > 0 || testAt(POWERSHELL_MERGE_REDIRECT_RE, input, index))))
        ? powerShellRedirect(input, index)
        : undefined
    if (redirect === false) return { kind: "opaque", reason: "invalid-redirect" }
    if (redirect) {
      if (redirectTarget || words.length === 0 || (clause && clause !== "member"))
        return { kind: "opaque", reason: "invalid-redirect" }
      redirectTarget = !redirect.includes("&")
      if (redirectTarget) hasFileRedirect = true
      resetMember()
      index += redirect.length - 1
      commandEnd = index + 1
      continue
    }
    if (!started && !words.length && !invocation && !expression && !clause && char === ":") {
      const label = matchAt(POWERSHELL_LABEL_RE, input, index)
      if (label) {
        index += label[0].length - 1
        continue
      }
    }
    if (
      !started &&
      !invocation &&
      !clause &&
      (!words.length ? !expression : words.every((item) => item.startsWith("["))) &&
      /[A-Za-z]/.test(char)
    ) {
      const keyword = matchAt(POWERSHELL_KEYWORD_RE, input, index)?.[0]?.toLowerCase()
      if (
        keyword &&
        (words.length > 0
          ? (keyword === "param" && testAt(POWERSHELL_PARAM_RE, input, index)) ||
            keyword === "class" ||
            keyword === "enum"
          : (keyword === "param" && testAt(POWERSHELL_PARAM_RE, input, index)) ||
            (keyword === "foreach" && testAt(POWERSHELL_FOREACH_RE, input, index)) ||
            (keyword === "until" && after === "do") ||
            ((keyword === "else" || keyword === "elseif") && after === "if") ||
            ((keyword === "catch" || keyword === "finally") && after === "try") ||
            /^(?:if|for|while|do|switch|function|filter|workflow|parallel|sequence|configuration|try|begin|process|end|clean|trap|class|enum|data|dynamicparam|using|break|continue)$/.test(
              keyword,
            ))
      ) {
        expression = /^(?:class|enum|break|continue)$/.test(keyword)
        clause =
          keyword === "using" || keyword === "break" || keyword === "continue"
            ? "member"
            : keyword === "param" || keyword === "until" || (keyword === "while" && after === "do")
              ? "paren"
              : keyword === "do"
                ? "do"
                : keyword === "if" || keyword === "elseif"
                  ? "if"
                  : keyword === "try" || keyword === "catch"
                    ? "try"
                    : keyword === "switch"
                      ? "switch"
                      : keyword === "class" || keyword === "enum"
                        ? "clause"
                        : "block"
        after = undefined
        index += keyword.length - 1
        continue
      }
      if (!words.length && keyword && /^(?:return|throw|exit)$/.test(keyword)) {
        after = undefined
        index += keyword.length - 1
        continue
      }
    }
    const assign = inExpression && !clause && (char === "=" || (/[-+*/%]/.test(char) && input[index + 1] === "="))
    if (assign || (inExpression && close === ")" && !started && testAt(POWERSHELL_IN_RE, input, index))) {
      if (assign) finishWord(index)
      words.length = 0
      rawWords.length = 0
      wordEnds.length = 0
      expression = false
      hasFileRedirect = false
      resetMember()
      if (!assign || char !== "=") index++
      continue
    }
    if (atBoundary && char === "@" && !testAt(POWERSHELL_AT_OPENER_RE, input, index + 1))
      return { kind: "opaque", reason: "invalid-structure" }
    if (atBoundary && char === "@" && (input[index + 1] === "'" || input[index + 1] === '"')) {
      if (started) finishWord(index)
      wordStart = index
      const literal = powerShellHereString(input, index, depth, budget, skipped)
      if (literal.kind === "opaque") return literal
      if (!words.length && !invocation) expression = true
      nestedCommands.push(...literal.commands)
      word = literal.source
      started = true
      index = literal.end
      finishWord(index + 1)
      memberChainStart = wordStart
      hasMemberAccess = false
      indexable = "closed"
      continue
    }
    if (char === "$" && input[index + 1] === "{") {
      const end = powerShellBracedVariable(input, index, skipped)
      if (end === undefined) return { kind: "opaque", reason: "invalid-structure" }
      if (!started && !words.length && !invocation && hash !== "switch") expression = true
      const dynamicMember = afterMemberOperator()
      if (dynamicMember) {
        indexable = "closed"
        hasMemberAccess = true
      } else if (atBoundary) {
        memberChainStart = index
        hasMemberAccess = false
        indexable = "closed"
      } else resetMember()
      word += input.slice(index, end + 1)
      started = true
      index = end
      if (expression && !redirectTarget && input[index + 1] !== "[") finishWord(index + 1)
      continue
    }
    const opener =
      (char === "$" || (atBoundary && char === "@")) && input[index + 1] === "("
        ? index + 1
        : atBoundary && char === "@" && input[index + 1] === "{"
          ? index + 1
          : char === "(" ||
              char === "{" ||
              (char === "[" &&
                (inExpression ||
                  Boolean(indexable) ||
                  (!started && !invocation && (!words.length || clause === "block" || clause === "try"))))
            ? index
            : undefined
    if (opener !== undefined) {
      const tokenIndex = index
      const openChar = input[opener]
      const dynamicMemberOpener = afterMemberOperator()
      const priorIndexable = Boolean(indexable)
      const isMethodCall =
        char === "(" &&
        opener === tokenIndex &&
        memberChainStart !== undefined &&
        ((indexable === "member" && started && !/[.:]$/.test(word)) ||
          (indexable === "closed" && !started && hasMemberAccess))
      const standaloneBlock = atBoundary || inExpression || char === "(" || openChar === "{"
      const blockClose = openChar === "(" ? ")" : openChar === "[" ? "]" : "}"
      const blockHash =
        openChar === "["
          ? true
          : char === "@" && openChar === "{"
            ? true
            : clause === "switch" && openChar === "{"
              ? "switch"
              : clause === "clause" && openChar === "{"
                ? "clause"
                : close === "]" && char === "(" && started
                  ? "clause"
                  : false
      if (started && (char === "{" || char === "(" || (char === "@" && atBoundary))) {
        finishWord(index)
        if (stopParsing) {
          index--
          continue
        }
        wordStart = index
      }
      if (!started && !words.length && !invocation) expression = true
      const result = scanPowerShellList(input, opener + 1, depth + 1, budget, blockClose, blockHash, skipped)
      if (result.kind === "opaque") return result
      nestedCommands.push(...result.commands)
      started = true
      word += input.slice(index, result.end + 1)
      index = result.end
      if (isMethodCall && memberChainStart !== undefined) {
        finishWord(index + 1)
        const callResource = input.slice(memberChainStart, result.end + 1)
        const head = input.slice(memberChainStart, opener)
        const args = input.slice(opener, result.end + 1)
        nestedCommands.push({
          resource: callResource,
          words: [head, args],
          rawWords: [head, args],
          wordEnds: [head.length, callResource.length],
        })
        indexable = "closed"
        hasMemberAccess = false
      } else if (openChar === "[") {
        indexable = "closed"
        if (!priorIndexable) memberChainStart = tokenIndex
        if (input[index + 1] !== "[") finishWord(index + 1)
      } else if (standaloneBlock) {
        finishWord(index + 1)
        indexable = "closed"
        if (!dynamicMemberOpener) memberChainStart = tokenIndex
        hasMemberAccess = dynamicMemberOpener
      }
      if ((clause === "paren" && char === "(") || (clause && clause !== "paren" && char === "{")) {
        const completed = clause === "do" || clause === "if" || clause === "try" ? clause : undefined
        clause = "member"
        finishCommand(index + 1)
        after = completed
      }
      continue
    }
    if (char === close) break
    if (char === "}" || char === ")" || (char === "]" && inExpression))
      return { kind: "opaque", reason: "invalid-structure" }
    if (
      !started &&
      words.length === 0 &&
      ((char === "&" && input[index + 1] !== "&") ||
        (char === "." && (!input[index + 1] || /[\s"'$(),;{|}&]/.test(input[index + 1]))))
    ) {
      if (invocation) return { kind: "opaque", reason: "invalid-structure" }
      segment = index
      invocation = true
      after = undefined
      continue
    }
    if (/\s/.test(char) && char !== "\n" && char !== "\r") {
      const memberOperator = afterMemberOperator()
      finishWord(index)
      if (!memberOperator) resetMember()
      continue
    }
    const next = input[index + 1]
    const separator =
      char === "\r" && next === "\n"
        ? char + next
        : (char === "&" && next === "&") || (char === "|" && next === "|")
          ? char + next
          : char === ";" || char === "|" || char === "&" || char === "\n" || char === "\r"
            ? char
            : undefined
    if (separator) {
      if (
        close === "]" &&
        (separator === ";" || separator === "|" || separator === "||" || separator === "&&" || separator === "&")
      )
        return { kind: "opaque", reason: "invalid-structure" }
      if (separator === "\n" || separator === "\r" || separator === "\r\n") {
        const prev = previousWord()
        const memberOperator = afterMemberOperator()
        if ((clause && clause !== "member") || prev.endsWith(",") || memberOperator) {
          finishWord(index)
          index += separator.length - 1
          if (!memberOperator) resetMember()
          continue
        }
        if (!started && !words.length && !invocation) {
          index += separator.length - 1
          resetMember()
          continue
        }
      }
      finishCommand(index, dangling || ![";", "\n", "\r", "\r\n"].includes(separator))
      dangling = ![";", "&", "\n", "\r", "\r\n"].includes(separator)
      statementHead = !dangling
      index += separator.length - 1
      continue
    }
    if (!started && !words.length && !invocation && hash !== "switch" && testAt(POWERSHELL_EXPRESSION_RE, input, index))
      expression = true
    if ((atBoundary || afterMemberOperator()) && char === "$") {
      if (testAt(POWERSHELL_INDEXABLE_VAR_RE, input, index + 1)) {
        if (afterMemberOperator()) hasMemberAccess = true
        else {
          memberChainStart = index
          hasMemberAccess = false
        }
        indexable = "variable"
      } else resetMember()
    } else if (indexable === "closed") {
      indexable =
        (char === "." && input[index + 1] !== "." && (!/\s/.test(input[index + 1] ?? "") || inExpression)) ||
        (!started && char === ":" && input[index + 1] === ":") ||
        (!started &&
          char === "?" &&
          input[index + 1] === "." &&
          input[index + 2] !== "." &&
          (!/\s/.test(input[index + 2] ?? "") || inExpression))
          ? "member"
          : !started && char === "?" && input[index + 1] === "["
            ? "closed"
            : false
      if (indexable === "member") hasMemberAccess = true
      else if (!indexable) resetMember()
    } else if (indexable === "variable") {
      indexable =
        (char === "." && input[index + 1] !== "." && (!/\s/.test(input[index + 1] ?? "") || inExpression)) ||
        (char === ":" && input[index + 1] === ":")
          ? "member"
          : (char === "." && input[index + 1] === ".") || !/[\p{L}\p{Nl}\d_:?]/u.test(char)
            ? false
            : "variable"
      if (indexable === "member") hasMemberAccess = true
      else if (!indexable) resetMember()
    } else if (indexable === "member") {
      indexable =
        char === "." && input[index + 1] === "."
          ? false
          : (char === "." && (!/\s/.test(input[index + 1] ?? "") || inExpression)) ||
              (char === ":" && (input[index + 1] === ":" || input[index - 1] === ":")) ||
              (char === "?" && input[index + 1] === "." && input[index + 2] !== ".") ||
              /[\p{L}\p{Nl}\d_]/u.test(char)
            ? "member"
            : false
      if (!indexable) resetMember()
    }
    after = undefined
    started = true
    dangling = false
    word += char
  }

  if (close !== undefined && input[index] !== close) return { kind: "opaque", reason: "invalid-structure" }
  if (quote) return { kind: "opaque", reason: "unterminated-quote" }
  finishCommand(index)
  if (redirectTarget || invalid || dangling) return { kind: "opaque", reason: "invalid-structure" }
  if (commands.some((command) => !command.words[0])) return { kind: "opaque", reason: "dynamic-command-name" }
  return { kind: "scanned", commands, end: index }
}

function powerShellEscape(input: string, start: number, lineContinuation = false, skipped?: ReadonlySet<number>) {
  let next = start + 1
  while (skipped?.has(next)) next++
  const char = input[next]
  if (char === undefined) return
  if (char === "\r" || char === "\n")
    return {
      value: lineContinuation && char === "\r" && input[next + 1] === "\n" ? "\r\n" : char,
      end: next + (lineContinuation && char === "\r" && input[next + 1] === "\n" ? 1 : 0),
    }
  if (char === "u" && input[next + 1] === "{") {
    const code = matchAt(POWERSHELL_UNICODE_ESCAPE_RE, input, next)
    if (!code || Number.parseInt(code[1], 16) > 0x10ffff) return
    return { value: String.fromCodePoint(Number.parseInt(code[1], 16)), end: next + code[0].length - 1 }
  }
  return { value: POWERSHELL_ESCAPES[char] ?? char, end: next }
}

function powerShellBracedVariable(input: string, start: number, skipped?: ReadonlySet<number>) {
  for (let index = start + 2; index < input.length; index++) {
    if (skipped?.has(index)) continue
    if (input[index] === "`") {
      const escape = powerShellEscape(input, index, false, skipped)
      if (!escape) return
      index = escape.end
      continue
    }
    if (input[index] === "}") return index > start + 2 ? index : undefined
  }
}

function powerShellSubExpression(
  input: string,
  start: number,
  hereString: boolean,
  budget: { remaining: number },
  skipped?: ReadonlySet<number>,
) {
  const nextSkipped = new Set(skipped)
  let depth = 1
  let rawEnd: number | undefined
  for (let index = start; index < input.length; index++) {
    if (--budget.remaining < 0) return
    if (nextSkipped.has(index)) continue
    const char = input[index]
    if (char === "(") depth++
    else if (char === ")") {
      if (--depth === 0 && rawEnd === undefined) rawEnd = index
    } else if (!hereString && (char === '"' || char === "`")) {
      let next = index + 1
      while (nextSkipped.has(next)) next++
      if (input[next] === '"') {
        nextSkipped.add(index)
        index = next
      }
    }
  }
  return { skipped: nextSkipped, rawEnd }
}

function powerShellStopParsing(input: string, start: number, skipped?: ReadonlySet<number>) {
  let quoted = false
  for (let index = start; index < input.length; index++) {
    if (skipped?.has(index)) continue
    if (input[index] === '"') quoted = !quoted
    if (
      input[index] === "\r" ||
      input[index] === "\n" ||
      ((input[index] === "|" || (input[index] === "&" && input[index + 1] === "&")) && !quoted)
    )
      return index
  }
  return input.length
}

function powerShellHereString(
  input: string,
  start: number,
  depth: number,
  budget: { remaining: number },
  skipped?: ReadonlySet<number>,
): (Result & { source: string; end: number }) | { kind: "opaque"; reason: OpaqueReason } {
  const header = matchAt(POWERSHELL_HERE_HEADER_RE, input, start)
  if (!header) return { kind: "opaque", reason: "unterminated-quote" }
  const quote = input[start + 1]
  const body = start + header[0].length
  const commands: Command[] = []
  let lineStart = true
  for (let index = body; index < input.length; index++) {
    if (--budget.remaining < 0) return { kind: "opaque", reason: "invalid-structure" }
    if (skipped?.has(index)) continue
    if (lineStart && input[index] === quote && input[index + 1] === "@") {
      const end =
        index > body && input[index - 1] === "\n" && input[index - 2] === "\r"
          ? index - 2
          : index > body
            ? index - 1
            : index
      return { kind: "scanned", commands, source: input.slice(body, end), end: index + 1 }
    }
    if (quote === '"') {
      if (input[index] === "`") {
        const escape = powerShellEscape(input, index, false, skipped)
        if (!escape) return { kind: "opaque", reason: "unterminated-escape" }
        index = escape.end
        lineStart = false
        continue
      }
      if (input[index] === "$" && input[index + 1] === "{") {
        const end = powerShellBracedVariable(input, index, skipped)
        if (end === undefined) return { kind: "opaque", reason: "invalid-structure" }
        index = end
        lineStart = false
        continue
      }
      if (input[index] === "$" && input[index + 1] === "(") {
        const sub = powerShellSubExpression(input, index + 2, true, budget, skipped)
        if (!sub) return { kind: "opaque", reason: "invalid-structure" }
        const result = scanPowerShellList(input, index + 2, depth + 1, budget, ")", false, sub.skipped)
        if (result.kind === "opaque") return result
        commands.push(...result.commands)
        index = sub.rawEnd !== undefined && sub.rawEnd > result.end ? sub.rawEnd : result.end
        lineStart = false
        continue
      }
    }
    lineStart = input[index] === "\r" || input[index] === "\n"
  }
  return { kind: "opaque", reason: "unterminated-quote" }
}

function powerShellRedirect(input: string, index: number) {
  let cursor = index
  if (input[cursor] === "*") cursor++
  else while (/\d/.test(input[cursor] ?? "")) cursor++
  if (input[cursor] !== ">") return
  cursor++
  if (input[cursor] === ">") cursor++
  if (input[cursor] === "&") {
    cursor++
    while (/\d/.test(input[cursor] ?? "")) cursor++
  }
  const redirect = input.slice(index, cursor)
  return /^(?:(?:[1-6]|\*)?>>?|[2-6*]>&1)$/.test(redirect) ? redirect : false
}
