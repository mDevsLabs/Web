// CommonMark 0.31.2 inline parser (a port of commonmark.js's delimiter-stack and bracket-stack algorithm),
// extended with GFM strikethrough and extended autolinks, and MaiCode's `$…$`, `$$…$$`, and `\(…\)` math.
import { normalizeURI } from "./entities"
import type { InlineNode } from "./types"

import {
  C_ASTERISK,
  C_UNDERSCORE,
  C_OPEN_BRACKET,
  C_CLOSE_BRACKET,
  C_LESSTHAN,
  C_AMPERSAND,
  C_OPEN_PAREN,
  C_CLOSE_PAREN,
  C_COLON,
  C_TILDE,
  INode,
} from "./inline-lexer"

export function convertChildren(parent: INode, gfm: boolean, inLink: boolean): InlineNode[] {
  const out: InlineNode[] = []
  let pendingText = ""
  let prevChar = ""
  const pushText = (s: string) => {
    if (!s) return
    const prev = out[out.length - 1]
    if (prev && prev.type === "text") prev.text += s
    else out.push({ type: "text", text: s })
  }
  const flush = () => {
    if (!pendingText) return
    if (gfm && !inLink) {
      for (const node of autolinkLiterals(pendingText, prevChar)) {
        if (node.type === "text") pushText(node.text)
        else out.push(node)
      }
    } else {
      pushText(pendingText)
    }
    prevChar = pendingText[pendingText.length - 1]!
    pendingText = ""
  }
  for (let n = parent.first; n; n = n.next) {
    switch (n.type) {
      case "text":
        if (gfm && !inLink && n.escaped) {
          flush()
          pushText(n.literal)
          prevChar = n.literal[n.literal.length - 1] ?? ""
        } else {
          pendingText += n.literal
        }
        break
      case "softbreak":
        pendingText += "\n"
        break
      case "linebreak":
        flush()
        out.push({ type: "br" })
        prevChar = "\n"
        break
      case "code":
        flush()
        out.push({ type: "code", text: n.literal })
        prevChar = "`"
        break
      case "emph":
        flush()
        out.push({ type: "em", children: convertChildren(n, gfm, inLink) })
        prevChar = "*"
        break
      case "strong":
        flush()
        out.push({ type: "strong", children: convertChildren(n, gfm, inLink) })
        prevChar = "*"
        break
      case "del":
        flush()
        out.push({ type: "del", children: convertChildren(n, gfm, inLink) })
        prevChar = "~"
        break
      case "link":
        flush()
        out.push({
          type: "link",
          href: n.destination,
          ...(n.title ? { title: n.title } : {}),
          children: convertChildren(n, gfm, true),
        })
        prevChar = ")"
        break
      case "image": {
        flush()
        const children = convertChildren(n, gfm, true)
        out.push({
          type: "image",
          src: n.destination,
          alt: inlinePlainText(children),
          ...(n.title ? { title: n.title } : {}),
          children,
        })
        prevChar = ")"
        break
      }
      case "html_inline":
        flush()
        out.push({ type: "html_inline", raw: n.literal })
        prevChar = ">"
        break
      case "math":
        flush()
        out.push({ type: "math", source: n.literal, delimiter: n.delimiter, display: n.display })
        prevChar = "$"
        break
    }
  }
  flush()
  return out
}

export function inlinePlainText(nodes: ReadonlyArray<InlineNode>): string {
  let out = ""
  for (const node of nodes) {
    switch (node.type) {
      case "text":
      case "code":
        out += node.text
        break
      case "strong":
      case "em":
      case "del":
      case "link":
        out += inlinePlainText(node.children)
        break
      case "image":
        out += node.children ? inlinePlainText(node.children) : node.alt
        break
      case "math":
        out += node.source
        break
      case "br":
        out += "\n"
        break
      case "html_inline":
        out += node.raw
        break
    }
  }
  return out
}

// GFM extended autolinks (www., http://, https://, ftp://, and bare emails), applied to merged text runs
// outside links, following cmark-gfm's autolink extension.

export function isAlnum(c: number): boolean {
  return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)
}

export function isAutolinkWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0b || c === 0x0c || c === 0x0d
}

export function isValidPrecedingForWww(s: string, i: number, prevChar: string): boolean {
  if (i === 0 && !prevChar) return true
  const c = i === 0 ? prevChar.charCodeAt(0) : s.charCodeAt(i - 1)
  return (
    isAutolinkWhitespace(c) ||
    c === C_ASTERISK ||
    c === C_UNDERSCORE ||
    c === C_TILDE ||
    c === C_OPEN_PAREN ||
    c === C_OPEN_BRACKET ||
    c === C_CLOSE_BRACKET
  )
}

/** Length of a valid domain at `i`, or 0. Mirrors cmark-gfm `check_domain`. */
export function checkDomain(s: string, i: number, allowShort: boolean): number {
  let np = 0
  let uscore1 = 0
  let uscore2 = 0
  let j = i
  for (; j < s.length; j++) {
    const c = s.charCodeAt(j)
    if (c === 0x5c /* \ */ && j + 1 < s.length) {
      // a backslash is never part of a domain
      break
    }
    if (c === C_UNDERSCORE) {
      uscore2++
    } else if (c === 0x2e /* . */) {
      uscore1 = uscore2
      uscore2 = 0
      np++
    } else if (!isAlnum(c) && c !== 0x2d /* - */ && c < 0x80) {
      break
    }
  }
  if ((uscore1 > 0 || uscore2 > 0) && np <= 10) return 0
  if (allowShort || np > 0) return j - i
  return 0
}

/** Trim trailing punctuation from a candidate link of length `len` starting at `start`. Mirrors cmark-gfm `autolink_delim`. */
export function autolinkDelim(s: string, start: number, len: number): number {
  for (let k = 0; k < len; k++) {
    if (s.charCodeAt(start + k) === C_LESSTHAN) {
      len = k
      break
    }
  }
  while (len > 0) {
    const cclose = s.charCodeAt(start + len - 1)
    if (cclose === C_CLOSE_PAREN) {
      let opening = 0
      let closing = 0
      for (let k = 0; k < len; k++) {
        const c = s.charCodeAt(start + k)
        if (c === C_OPEN_PAREN) opening++
        else if (c === C_CLOSE_PAREN) closing++
      }
      if (closing <= opening) break
      len--
    } else if (
      cclose === 0x3f /* ? */ ||
      cclose === 0x21 /* ! */ ||
      cclose === 0x2e /* . */ ||
      cclose === 0x2c /* , */ ||
      cclose === 0x3a /* : */ ||
      cclose === C_ASTERISK ||
      cclose === C_UNDERSCORE ||
      cclose === C_TILDE ||
      cclose === 0x27 /* ' */ ||
      cclose === 0x22 /* " */
    ) {
      len--
    } else if (cclose === 0x3b /* ; */) {
      let newEnd = len - 2
      while (newEnd > 0 && isAlnum(s.charCodeAt(start + newEnd))) newEnd--
      if (newEnd < len - 2 && s.charCodeAt(start + newEnd) === C_AMPERSAND) len = newEnd
      else len--
    } else {
      break
    }
  }
  return len
}

export function matchWww(s: string, i: number, prevChar: string): number {
  if (!isValidPrecedingForWww(s, i, prevChar)) return 0
  if (!s.startsWith("www.", i)) return 0
  const domainLen = checkDomain(s, i, false)
  if (domainLen === 0) return 0
  let end = i + domainLen
  while (end < s.length && !isAutolinkWhitespace(s.charCodeAt(end))) end++
  return autolinkDelim(s, i, end - i)
}

export function matchUrl(s: string, i: number, prevChar: string): { len: number; schemeLen: number } | null {
  // `i` points at ':' of "://"
  if (!s.startsWith("://", i)) return null
  let start = i
  while (start > 0 && /[A-Za-z]/.test(s[start - 1]!)) start--
  if (start === 0 && prevChar && /[A-Za-z]/.test(prevChar)) return null
  const scheme = s.slice(start, i).toLowerCase()
  const matchedScheme = scheme === "https" || scheme === "http" || scheme === "ftp" ? scheme : ""
  if (!matchedScheme) return null
  const schemeStart = start
  const domainLen = checkDomain(s, i + 3, true)
  if (domainLen === 0) return null
  let end = i + 3 + domainLen
  while (end < s.length && !isAutolinkWhitespace(s.charCodeAt(end))) end++
  const len = autolinkDelim(s, schemeStart, end - schemeStart)
  if (len <= i + 3 - schemeStart) return null
  return { len, schemeLen: i - schemeStart }
}

export function isEmailLocal(c: number): boolean {
  return isAlnum(c) || c === 0x2e || c === 0x2b || c === 0x2d || c === C_UNDERSCORE
}

export function matchEmail(
  s: string,
  at: number,
  minStart: number,
  prevChar: string,
): { start: number; end: number } | null {
  let start = at
  while (start > minStart && isEmailLocal(s.charCodeAt(start - 1))) start--
  if (start === at) return null
  if (start > 0) {
    if (s.charCodeAt(start - 1) === 0x2f /* / */) return null
  } else if (prevChar) {
    const pc = prevChar.charCodeAt(0)
    if (pc === 0x2f /* / */ || isEmailLocal(pc)) return null
  }
  let np = 0
  let end = at + 1
  for (; end < s.length; end++) {
    const c = s.charCodeAt(end)
    if (isAlnum(c)) continue
    if (c === 0x40 /* @ */) return null
    if (c === 0x2e && end + 1 < s.length && isAlnum(s.charCodeAt(end + 1))) {
      np++
      continue
    }
    if (c !== 0x2d && c !== C_UNDERSCORE) break
  }
  if (end - at < 2 || np === 0) return null
  const last = s.charCodeAt(end - 1)
  if (!((last >= 0x41 && last <= 0x5a) || (last >= 0x61 && last <= 0x7a))) return null
  return { start, end }
}

export const RE_AUTOLINK_CANDIDATE = /www\.|:\/\/|@/i

export function autolinkLiterals(s: string, prevChar: string): InlineNode[] {
  if (!RE_AUTOLINK_CANDIDATE.test(s)) return [{ type: "text", text: s }]
  const out: InlineNode[] = []
  let textStart = 0
  let i = 0
  const emit = (start: number, end: number, href: string) => {
    if (start > textStart) out.push({ type: "text", text: s.slice(textStart, start) })
    const label = s.slice(start, end)
    out.push({ type: "link", href: normalizeURI(href), children: [{ type: "text", text: label }] })
    textStart = end
    i = end
  }
  while (i < s.length) {
    const c = s.charCodeAt(i)
    if ((c === 0x77 || c === 0x57) && s.startsWith("www.", i)) {
      const len = matchWww(s, i, prevChar)
      if (len > 0) {
        emit(i, i + len, "http://" + s.slice(i, i + len))
        continue
      }
    } else if (c === C_COLON) {
      const m = matchUrl(s, i, prevChar)
      if (m) {
        const start = i - m.schemeLen
        if (start >= textStart) {
          emit(start, start + m.len, s.slice(start, start + m.len))
          continue
        }
      }
    } else if (c === 0x40 /* @ */) {
      const m = matchEmail(s, i, textStart, prevChar)
      if (m) {
        emit(m.start, m.end, "mailto:" + s.slice(m.start, m.end))
        continue
      }
    }
    i++
  }
  if (textStart === 0) return [{ type: "text", text: s }]
  if (textStart < s.length) out.push({ type: "text", text: s.slice(textStart) })
  return out
}
