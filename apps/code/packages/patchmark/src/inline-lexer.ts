// CommonMark 0.31.2 inline parser (a port of commonmark.js's delimiter-stack and bracket-stack algorithm),
// extended with GFM strikethrough and extended autolinks, and MaiCode's `$…$`, `$$…$$`, and `\(…\)` math.
import { ENTITY_PATTERN, ESCAPABLE } from "./entities"
import type { MathDelimiter } from "./types"

export interface ReferenceDef {
  href: string
  title?: string
  /** Source text of the definition (container prefixes stripped), for renderers that re-parse a block on its own */
  raw?: string
  /** 1-based start line of the paragraph that defined this reference */
  line?: number
}

export type RefMap = Map<string, ReferenceDef>

export interface InlineParseOptions {
  gfm?: boolean
  math?: boolean
  defs?: ReadonlyMap<string, ReferenceDef>
  unresolvedRefs?: Set<string>
  usedRefs?: Set<string>
}

export const C_NEWLINE = 10
export const C_ASTERISK = 42
export const C_UNDERSCORE = 95
export const C_BACKTICK = 96
export const C_OPEN_BRACKET = 91
export const C_CLOSE_BRACKET = 93
export const C_LESSTHAN = 60
export const C_BANG = 33
export const C_BACKSLASH = 92
export const C_AMPERSAND = 38
export const C_OPEN_PAREN = 40
export const C_CLOSE_PAREN = 41
export const C_COLON = 58
export const C_TILDE = 126
export const C_DOLLAR = 36

export const ESCAPED_CHAR = "\\\\" + ESCAPABLE
export const TAGNAME = "[A-Za-z][A-Za-z0-9-]*"
export const ATTRIBUTENAME = "[a-zA-Z_:][a-zA-Z0-9:._-]*"
export const UNQUOTEDVALUE = "[^\"'=<>`\\x00-\\x20]+"
export const SINGLEQUOTEDVALUE = "'[^']*'"
export const DOUBLEQUOTEDVALUE = '"[^"]*"'
export const ATTRIBUTEVALUE = "(?:" + UNQUOTEDVALUE + "|" + SINGLEQUOTEDVALUE + "|" + DOUBLEQUOTEDVALUE + ")"
export const ATTRIBUTEVALUESPEC = "(?:\\s*=\\s*" + ATTRIBUTEVALUE + ")"
export const ATTRIBUTE = "(?:\\s+" + ATTRIBUTENAME + ATTRIBUTEVALUESPEC + "?)"
export const OPENTAG = "<" + TAGNAME + ATTRIBUTE + "*\\s*/?>"
export const CLOSETAG = "</" + TAGNAME + "\\s*[>]"
export const HTMLCOMMENT = "<!-->|<!--->|<!--[\\s\\S]*?-->"
export const PROCESSINGINSTRUCTION = "[<][?][\\s\\S]*?[?][>]"
export const DECLARATION = "<![A-Za-z]+[^>]*>"
export const CDATA = "<!\\[CDATA\\[[\\s\\S]*?\\]\\]>"
export const HTMLTAG =
  "(?:" +
  OPENTAG +
  "|" +
  CLOSETAG +
  "|" +
  HTMLCOMMENT +
  "|" +
  PROCESSINGINSTRUCTION +
  "|" +
  DECLARATION +
  "|" +
  CDATA +
  ")"
export const reHtmlTag = new RegExp(HTMLTAG, "y")

export const rePunctuation = /^[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~\p{P}\p{S}]/u
export const reLinkTitle = new RegExp(
  '(?:"(' +
    ESCAPED_CHAR +
    '|\\\\[^\\\\]|[^\\\\"\\x00])*"' +
    "|'(" +
    ESCAPED_CHAR +
    "|\\\\[^\\\\]|[^\\\\'\\x00])*'" +
    "|\\((" +
    ESCAPED_CHAR +
    "|\\\\[^\\\\]|[^\\\\()\\x00])*\\))",
  "y",
)
export const reLinkDestinationBraces = /(?:<(?:[^<>\n\\\x00]|\\.)*>)/y
export const reEscapable = new RegExp("^" + ESCAPABLE)
export const reEntityHere = new RegExp(ENTITY_PATTERN, "iy")
export const reTicks = /`+/g
export const reTicksHere = /`+/y
export const reEmailAutolink =
  /<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/y
export const reAutolink = /<[A-Za-z][A-Za-z0-9.+-]{1,31}:[^<>\x00-\x20]*>/iy
export const reSpnl = / *(?:\n *)?/y
export const reWhitespaceChar = /^[ \t\n\x0b\x0c\x0d]/
export const reUnicodeWhitespaceChar = /^\s/
export const reFinalSpace = / *$/
export const reInitialSpace = / */y
export const reSpaceAtEndOfLine = / *(?:\n|$)/y
export const reLinkLabel = /\[(?:[^\\[\]]|\\.){0,1000}\]/sy
export const reMainCore = /[^\n`[\]\\!<&*_'"]+/y
export const reMainGfm = /[^\n`[\]\\!<&*_'"~]+/y
export const reMainMath = /[^\n`[\]\\!<&*_'"$]+/y
export const reMainGfmMath = /[^\n`[\]\\!<&*_'"~$]+/y

// MaiCode's marked math extension (packages/ui/src/context/marked-parser.tsx), verbatim
export const reInlineDollarMath =
  /\$\$(?!\$)((?:\\.|[^\\\n])*?(?:\\.|[^\\\n$]))\$\$|\$(?=[^\s$])((?:\\.|[^\\\n$])*?(?:\\\S|[^\s\\$]))\$(?!\w)/y
export const reInlineParenMath = /\\\(((?:\\.|[^\\\n])*?)\\\)/y

export type NodeType =
  | "text"
  | "softbreak"
  | "linebreak"
  | "code"
  | "emph"
  | "strong"
  | "del"
  | "link"
  | "image"
  | "html_inline"
  | "math"
  | "root"

export class INode {
  type: NodeType
  literal = ""
  escaped = false
  destination = ""
  title = ""
  delimiter: MathDelimiter = "dollar"
  display = false
  parent: INode | null = null
  first: INode | null = null
  last: INode | null = null
  next: INode | null = null
  prev: INode | null = null

  constructor(type: NodeType, literal = "") {
    this.type = type
    this.literal = literal
  }

  appendChild(child: INode) {
    child.unlink()
    child.parent = this
    if (this.last) {
      this.last.next = child
      child.prev = this.last
      this.last = child
    } else {
      this.first = child
      this.last = child
    }
  }

  insertAfter(sibling: INode) {
    sibling.unlink()
    sibling.next = this.next
    if (sibling.next) sibling.next.prev = sibling
    sibling.prev = this
    this.next = sibling
    sibling.parent = this.parent
    if (sibling.parent && !sibling.next) sibling.parent.last = sibling
  }

  insertBefore(sibling: INode) {
    sibling.unlink()
    sibling.prev = this.prev
    if (sibling.prev) sibling.prev.next = sibling
    sibling.next = this
    this.prev = sibling
    sibling.parent = this.parent
    if (sibling.parent && !sibling.prev) sibling.parent.first = sibling
  }

  unlink() {
    if (this.prev) this.prev.next = this.next
    else if (this.parent) this.parent.first = this.next
    if (this.next) this.next.prev = this.prev
    else if (this.parent) this.parent.last = this.prev
    this.parent = null
    this.next = null
    this.prev = null
  }
}

export interface Delimiter {
  cc: number
  numdelims: number
  origdelims: number
  node: INode
  previous: Delimiter | null
  next: Delimiter | null
  canOpen: boolean
  canClose: boolean
}

export interface Bracket {
  node: INode
  previous: Bracket | null
  previousDelimiter: Delimiter | null
  index: number
  image: boolean
  active: boolean
  bracketAfter: boolean
}

export const text = (s: string) => new INode("text", s)

/** Normalize a link label: strip brackets, trim, collapse whitespace, Unicode case fold */
export function normalizeReference(label: string): string {
  return label
    .slice(1, label.length - 1)
    .trim()
    .replace(/[ \t\r\n]+/g, " ")
    .toLowerCase()
    .toUpperCase()
}

export function isSpecialFastPath(src: string, gfm: boolean, math: boolean): boolean {
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i)
    if (
      c === C_NEWLINE ||
      c === C_BACKSLASH ||
      c === C_BACKTICK ||
      c === C_ASTERISK ||
      c === C_UNDERSCORE ||
      c === C_OPEN_BRACKET ||
      c === C_CLOSE_BRACKET ||
      c === C_BANG ||
      c === C_LESSTHAN ||
      c === C_AMPERSAND ||
      (gfm && (c === C_TILDE || c === C_COLON || c === 0x40 /* @ */ || c === 0x2e)) /* . */ ||
      (math && c === C_DOLLAR)
    ) {
      return true
    }
  }
  return false
}
