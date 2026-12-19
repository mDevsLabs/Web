// CommonMark 0.31.2 inline parser (a port of commonmark.js's delimiter-stack and bracket-stack algorithm),
// extended with GFM strikethrough and extended autolinks, and MaiCode's `$…$`, `$$…$$`, and `\(…\)` math.
import { decodeEntity, normalizeURI, unescapeString } from "./entities"
import type { InlineNode } from "./types"

import {
  type ReferenceDef,
  type RefMap,
  type InlineParseOptions,
  C_NEWLINE,
  C_ASTERISK,
  C_UNDERSCORE,
  C_BACKTICK,
  C_OPEN_BRACKET,
  C_CLOSE_BRACKET,
  C_LESSTHAN,
  C_BANG,
  C_BACKSLASH,
  C_AMPERSAND,
  C_OPEN_PAREN,
  C_CLOSE_PAREN,
  C_COLON,
  C_TILDE,
  C_DOLLAR,
  reHtmlTag,
  rePunctuation,
  reLinkTitle,
  reLinkDestinationBraces,
  reEscapable,
  reEntityHere,
  reTicks,
  reTicksHere,
  reEmailAutolink,
  reAutolink,
  reSpnl,
  reWhitespaceChar,
  reUnicodeWhitespaceChar,
  reFinalSpace,
  reInitialSpace,
  reSpaceAtEndOfLine,
  reLinkLabel,
  reMainCore,
  reMainGfm,
  reMainMath,
  reMainGfmMath,
  reInlineDollarMath,
  reInlineParenMath,
  INode,
  type Delimiter,
  type Bracket,
  text,
  normalizeReference,
  isSpecialFastPath,
} from "./inline-lexer"
import { convertChildren } from "./inline-post"

export { healStreamingInline } from "./heal"
export {
  OPENTAG,
  CLOSETAG,
  normalizeReference,
  type ReferenceDef,
  type RefMap,
  type InlineParseOptions,
} from "./inline-lexer"

class InlineParser {
  subject = ""
  pos = 0
  delimiters: Delimiter | null = null
  brackets: Bracket | null = null
  refmap: ReadonlyMap<string, ReferenceDef> = new Map()
  gfm = false
  math = false
  reMain = reMainCore
  tickRuns: Map<number, number[]> | null = null
  unresolvedRefs?: Set<string>
  usedRefs?: Set<string>

  /** `re` must be sticky (anchored at `pos`) or global (searching forward from `pos`) */
  match(re: RegExp): string | null {
    re.lastIndex = this.pos
    const m = re.exec(this.subject)
    if (m === null) return null
    this.pos = re.lastIndex
    return m[0]
  }

  peek(): number {
    return this.pos < this.subject.length ? this.subject.charCodeAt(this.pos) : -1
  }

  spnl(): true {
    this.match(reSpnl)
    return true
  }

  parseBackticks(block: INode): boolean {
    const ticks = this.match(reTicksHere)
    if (ticks === null) return false
    const afterOpenTicks = this.pos
    const len = ticks.length
    if (this.tickRuns === null) {
      const first = this.match(reTicks)
      if (first === null) {
        this.pos = afterOpenTicks
        block.appendChild(text(ticks))
        return true
      }
      if (first.length === len) {
        const node = new INode("code")
        const contents = this.subject.slice(afterOpenTicks, this.pos - len).replace(/\n/gm, " ")
        if (
          contents.length > 0 &&
          /[^ ]/.test(contents) &&
          contents[0] === " " &&
          contents[contents.length - 1] === " "
        ) {
          node.literal = contents.slice(1, contents.length - 1)
        } else {
          node.literal = contents
        }
        block.appendChild(node)
        return true
      }
      const map = new Map<number, number[]>()
      map.set(first.length, [this.pos])
      let m: string | null
      while ((m = this.match(reTicks)) !== null) {
        let list = map.get(m.length)
        if (!list) map.set(m.length, (list = []))
        list.push(this.pos)
      }
      this.tickRuns = map
    }
    const candidates = this.tickRuns.get(len)
    if (candidates) {
      for (let i = 0; i < candidates.length; i++) {
        const endPos = candidates[i]!
        if (endPos - len >= afterOpenTicks) {
          this.pos = endPos
          const node = new INode("code")
          const contents = this.subject.slice(afterOpenTicks, endPos - len).replace(/\n/gm, " ")
          if (
            contents.length > 0 &&
            /[^ ]/.test(contents) &&
            contents[0] === " " &&
            contents[contents.length - 1] === " "
          ) {
            node.literal = contents.slice(1, contents.length - 1)
          } else {
            node.literal = contents
          }
          block.appendChild(node)
          return true
        }
      }
    }
    this.pos = afterOpenTicks
    block.appendChild(text(ticks))
    return true
  }

  parseBackslash(block: INode): boolean {
    const subj = this.subject
    if (this.math) {
      reInlineParenMath.lastIndex = this.pos
      const m = reInlineParenMath.exec(subj)
      if (m) {
        const node = new INode("math", m[1]!.trim())
        node.delimiter = "paren"
        node.display = false
        block.appendChild(node)
        this.pos += m[0].length
        return true
      }
    }
    this.pos += 1
    if (this.peek() === C_NEWLINE) {
      this.pos += 1
      block.appendChild(new INode("linebreak"))
    } else if (reEscapable.test(subj.charAt(this.pos))) {
      const node = text(subj.charAt(this.pos))
      node.escaped = true
      block.appendChild(node)
      this.pos += 1
    } else {
      block.appendChild(text("\\"))
    }
    return true
  }

  parseDollar(block: INode): boolean {
    reInlineDollarMath.lastIndex = this.pos
    const m = reInlineDollarMath.exec(this.subject)
    if (!m) return false
    const display = m[1] !== undefined
    const node = new INode("math", (m[1] ?? m[2])!.trim())
    node.delimiter = display ? "double-dollar" : "dollar"
    node.display = display
    block.appendChild(node)
    this.pos += m[0].length
    return true
  }

  parseAutolink(block: INode): boolean {
    let m: string | null
    if ((m = this.match(reEmailAutolink))) {
      const dest = m.slice(1, m.length - 1)
      const node = new INode("link")
      node.destination = normalizeURI("mailto:" + dest)
      node.appendChild(text(dest))
      block.appendChild(node)
      return true
    }
    if ((m = this.match(reAutolink))) {
      const dest = m.slice(1, m.length - 1)
      const node = new INode("link")
      node.destination = normalizeURI(dest)
      node.appendChild(text(dest))
      block.appendChild(node)
      return true
    }
    return false
  }

  parseHtmlTag(block: INode): boolean {
    const m = this.match(reHtmlTag)
    if (m === null) return false
    block.appendChild(new INode("html_inline", m))
    return true
  }

  scanDelims(cc: number): { numdelims: number; canOpen: boolean; canClose: boolean } | null {
    let numdelims = 0
    const startpos = this.pos
    while (this.peek() === cc) {
      numdelims++
      this.pos++
    }
    if (numdelims === 0) return null

    const charBefore = startpos === 0 ? "\n" : this.subject.charAt(startpos - 1)
    const ccAfter = this.peek()
    const charAfter = ccAfter === -1 ? "\n" : this.subject.charAt(this.pos)

    const afterIsWhitespace = reUnicodeWhitespaceChar.test(charAfter)
    const afterIsPunctuation = rePunctuation.test(charAfter)
    const beforeIsWhitespace = reUnicodeWhitespaceChar.test(charBefore)
    const beforeIsPunctuation = rePunctuation.test(charBefore)

    const leftFlanking =
      (!afterIsWhitespace && (!afterIsPunctuation || beforeIsWhitespace || beforeIsPunctuation)) ||
      (this.gfm && cc !== C_TILDE && charAfter === "~")
    const rightFlanking =
      (!beforeIsWhitespace && (!beforeIsPunctuation || afterIsWhitespace || afterIsPunctuation)) ||
      (this.gfm && cc !== C_TILDE && charBefore === "~")
    let canOpen: boolean
    let canClose: boolean
    if (cc === C_UNDERSCORE) {
      canOpen = leftFlanking && (!rightFlanking || beforeIsPunctuation)
      canClose = rightFlanking && (!leftFlanking || afterIsPunctuation)
    } else {
      canOpen = leftFlanking
      canClose = rightFlanking
    }
    if (cc === C_TILDE && numdelims > 2) {
      canOpen = false
      canClose = false
    }
    this.pos = startpos
    return { numdelims, canOpen, canClose }
  }

  handleDelim(cc: number, block: INode): boolean {
    const res = this.scanDelims(cc)
    if (!res) return false
    const numdelims = res.numdelims
    const startpos = this.pos
    this.pos += numdelims
    const node = text(this.subject.slice(startpos, this.pos))
    block.appendChild(node)

    if (res.canOpen || res.canClose) {
      this.delimiters = {
        cc,
        numdelims,
        origdelims: numdelims,
        node,
        previous: this.delimiters,
        next: null,
        canOpen: res.canOpen,
        canClose: res.canClose,
      }
      if (this.delimiters.previous !== null) this.delimiters.previous.next = this.delimiters
    }
    return true
  }

  removeDelimiter(delim: Delimiter) {
    if (delim.previous !== null) delim.previous.next = delim.next
    if (delim.next === null) this.delimiters = delim.previous
    else delim.next.previous = delim.previous
  }

  processEmphasis(stackBottom: Delimiter | null) {
    if (this.delimiters === stackBottom) return
    const openersBottom: (Delimiter | null)[] = []
    for (let i = 0; i < 16; i++) openersBottom[i] = stackBottom

    let closer = this.delimiters
    while (closer !== null && closer.previous !== stackBottom) closer = closer.previous

    while (closer !== null) {
      const closercc = closer.cc
      if (!closer.canClose) {
        closer = closer.next
        continue
      }
      let opener = closer.previous
      let openerFound = false
      const openersBottomIndex =
        closercc === C_UNDERSCORE
          ? 2 + (closer.canOpen ? 3 : 0) + (closer.origdelims % 3)
          : closercc === C_ASTERISK
            ? 8 + (closer.canOpen ? 3 : 0) + (closer.origdelims % 3)
            : 14 + (closer.origdelims === 2 ? 1 : 0)
      while (opener !== null && opener !== stackBottom && opener !== openersBottom[openersBottomIndex]) {
        if (closercc === C_TILDE) {
          if (opener.cc === C_TILDE && opener.canOpen && opener.origdelims === closer.origdelims) {
            openerFound = true
            break
          }
        } else {
          const oddMatch =
            (closer.canOpen || opener.canClose) &&
            closer.origdelims % 3 !== 0 &&
            (opener.origdelims + closer.origdelims) % 3 === 0
          if (opener.cc === closer.cc && opener.canOpen && !oddMatch) {
            openerFound = true
            break
          }
        }
        opener = opener.previous
      }
      const oldCloser = closer

      if (!openerFound) {
        closer = closer.next
      } else {
        const op = opener!
        const useDelims = closercc === C_TILDE ? closer.numdelims : closer.numdelims >= 2 && op.numdelims >= 2 ? 2 : 1
        const openerInl = op.node
        const closerInl = closer.node
        op.numdelims -= useDelims
        closer.numdelims -= useDelims
        openerInl.literal = openerInl.literal.slice(0, openerInl.literal.length - useDelims)
        closerInl.literal = closerInl.literal.slice(0, closerInl.literal.length - useDelims)

        const emph = new INode(closercc === C_TILDE ? "del" : useDelims === 1 ? "emph" : "strong")
        let tmp = openerInl.next
        while (tmp && tmp !== closerInl) {
          const next = tmp.next
          tmp.unlink()
          emph.appendChild(tmp)
          tmp = next
        }
        openerInl.insertAfter(emph)

        // remove delimiters between opener and closer
        if (op.next !== closer) {
          op.next = closer
          closer.previous = op
        }

        if (op.numdelims === 0) {
          openerInl.unlink()
          this.removeDelimiter(op)
        }
        if (closer.numdelims === 0) {
          closerInl.unlink()
          const tempstack = closer.next
          this.removeDelimiter(closer)
          closer = tempstack
        }
      }
      if (!openerFound) {
        openersBottom[openersBottomIndex] = oldCloser.previous
        if (!oldCloser.canOpen) this.removeDelimiter(oldCloser)
      }
    }

    while (this.delimiters !== null && this.delimiters !== stackBottom) this.removeDelimiter(this.delimiters)
  }

  parseLinkTitle(): string | null {
    const title = this.match(reLinkTitle)
    if (title === null) return null
    return unescapeString(title.slice(1, -1))
  }

  parseLinkDestination(): string | null {
    let res = this.match(reLinkDestinationBraces)
    if (res !== null) return normalizeURI(unescapeString(res.slice(1, -1)))
    if (this.peek() === C_LESSTHAN) return null
    const savepos = this.pos
    let openparens = 0
    let c: number
    while ((c = this.peek()) !== -1) {
      if (c === C_BACKSLASH && reEscapable.test(this.subject.charAt(this.pos + 1))) {
        this.pos += 1
        if (this.peek() !== -1) this.pos += 1
      } else if (c === C_OPEN_PAREN) {
        this.pos += 1
        openparens += 1
      } else if (c === C_CLOSE_PAREN) {
        if (openparens < 1) break
        this.pos += 1
        openparens -= 1
      } else if (reWhitespaceChar.test(String.fromCharCode(c))) {
        break
      } else if (c < 0x20 || c === 0x7f) {
        break
      } else {
        this.pos += 1
      }
    }
    if (this.pos === savepos && c !== C_CLOSE_PAREN) return null
    if (openparens !== 0) return null
    res = this.subject.slice(savepos, this.pos)
    return normalizeURI(unescapeString(res))
  }

  parseLinkLabel(): number {
    const m = this.match(reLinkLabel)
    if (m === null || m.length > 1001) return 0
    return m.length
  }

  parseOpenBracket(block: INode): boolean {
    const startpos = this.pos
    this.pos += 1
    const node = text("[")
    block.appendChild(node)
    this.addBracket(node, startpos, false)
    return true
  }

  parseBang(block: INode): boolean {
    const startpos = this.pos
    this.pos += 1
    if (this.peek() === C_OPEN_BRACKET) {
      this.pos += 1
      const node = text("![")
      block.appendChild(node)
      this.addBracket(node, startpos + 1, true)
    } else {
      block.appendChild(text("!"))
    }
    return true
  }

  lookupRef(label: string): ReferenceDef | undefined {
    const norm = normalizeReference(label)
    const def = this.refmap.get(norm)
    if (def) this.usedRefs?.add(norm)
    else if (norm) this.unresolvedRefs?.add(norm)
    return def
  }

  parseCloseBracket(block: INode): boolean {
    let dest: string | null = null
    let title: string | null = null
    let matched = false

    this.pos += 1
    const startpos = this.pos
    let opener = this.brackets
    if (opener === null) {
      block.appendChild(text("]"))
      return true
    }
    if (!opener.active) {
      block.appendChild(text("]"))
      this.removeBracket()
      return true
    }
    const isImage = opener.image
    const savepos = this.pos

    if (this.peek() === C_OPEN_PAREN) {
      this.pos++
      if (
        this.spnl() &&
        (dest = this.parseLinkDestination()) !== null &&
        this.spnl() &&
        ((reWhitespaceChar.test(this.subject.charAt(this.pos - 1)) && (title = this.parseLinkTitle())) || true) &&
        this.spnl() &&
        this.peek() === C_CLOSE_PAREN
      ) {
        this.pos += 1
        matched = true
      } else {
        this.pos = savepos
      }
    }

    if (!matched) {
      const beforelabel = this.pos
      const n = this.parseLinkLabel()
      let reflabel: string | undefined
      if (n > 2) {
        reflabel = this.subject.slice(beforelabel, beforelabel + n)
      } else if (!opener.bracketAfter) {
        reflabel = this.subject.slice(opener.index, startpos)
      }
      if (n === 0) this.pos = savepos
      if (reflabel) {
        const link = this.lookupRef(reflabel)
        if (link) {
          dest = link.href
          title = link.title ?? null
          matched = true
        }
      }
    }

    if (matched) {
      const node = new INode(isImage ? "image" : "link")
      node.destination = dest ?? ""
      node.title = title || ""
      let tmp = opener.node.next
      while (tmp) {
        const next = tmp.next
        tmp.unlink()
        node.appendChild(tmp)
        tmp = next
      }
      block.appendChild(node)
      this.processEmphasis(opener.previousDelimiter)
      this.removeBracket()
      opener.node.unlink()
      if (!isImage) {
        opener = this.brackets
        while (opener !== null) {
          if (!opener.image) {
            if (!opener.active) break
            opener.active = false
          }
          opener = opener.previous
        }
      }
      return true
    }

    this.removeBracket()
    this.pos = startpos
    block.appendChild(text("]"))
    return true
  }

  addBracket(node: INode, index: number, image: boolean) {
    if (this.brackets !== null) this.brackets.bracketAfter = true
    this.brackets = {
      node,
      previous: this.brackets,
      previousDelimiter: this.delimiters,
      index,
      image,
      active: true,
      bracketAfter: false,
    }
  }

  removeBracket() {
    this.brackets = this.brackets!.previous
  }

  parseEntity(block: INode): boolean {
    const m = this.match(reEntityHere)
    if (!m) return false
    const node = text(decodeEntity(m))
    node.escaped = true
    block.appendChild(node)
    return true
  }

  parseString(block: INode): boolean {
    const m = this.match(this.reMain)
    if (!m) return false
    block.appendChild(text(m))
    return true
  }

  parseNewline(block: INode): boolean {
    this.pos += 1
    const lastc = block.last
    if (lastc && lastc.type === "text" && lastc.literal[lastc.literal.length - 1] === " ") {
      const hardbreak = lastc.literal[lastc.literal.length - 2] === " "
      lastc.literal = lastc.literal.replace(reFinalSpace, "")
      block.appendChild(new INode(hardbreak ? "linebreak" : "softbreak"))
    } else {
      block.appendChild(new INode("softbreak"))
    }
    this.match(reInitialSpace)
    return true
  }

  /** Attempt to parse a link reference definition at the start of `s`, adding it to `refmap`. Returns chars consumed. */
  parseReference(s: string, refmap: RefMap): number {
    this.subject = s
    this.pos = 0
    const startpos = 0
    let title: string | null = null

    const matchChars = this.parseLinkLabel()
    if (matchChars === 0) return 0
    const rawlabel = this.subject.slice(0, matchChars)

    if (this.peek() === C_COLON) {
      this.pos++
    } else {
      this.pos = startpos
      return 0
    }

    this.spnl()
    const dest = this.parseLinkDestination()
    if (dest === null) {
      this.pos = startpos
      return 0
    }

    const beforetitle = this.pos
    this.spnl()
    if (this.pos !== beforetitle) title = this.parseLinkTitle()
    if (title === null) this.pos = beforetitle

    let atLineEnd = true
    if (this.match(reSpaceAtEndOfLine) === null) {
      if (title === null) {
        atLineEnd = false
      } else {
        title = null
        this.pos = beforetitle
        atLineEnd = this.match(reSpaceAtEndOfLine) !== null
      }
    }
    if (!atLineEnd) {
      this.pos = startpos
      return 0
    }

    const normlabel = normalizeReference(rawlabel)
    if (normlabel === "") {
      this.pos = startpos
      return 0
    }
    if (!refmap.has(normlabel)) {
      refmap.set(normlabel, {
        href: dest,
        ...(title ? { title } : {}),
        raw: s.slice(0, this.pos).trim(),
      })
    }
    return this.pos - startpos
  }

  parseInline(block: INode): boolean {
    const c = this.peek()
    if (c === -1) return false
    let res = false
    switch (c) {
      case C_NEWLINE:
        res = this.parseNewline(block)
        break
      case C_BACKSLASH:
        res = this.parseBackslash(block)
        break
      case C_BACKTICK:
        res = this.parseBackticks(block)
        break
      case C_ASTERISK:
      case C_UNDERSCORE:
        res = this.handleDelim(c, block)
        break
      case C_TILDE:
        res = this.gfm && this.handleDelim(c, block)
        break
      case C_DOLLAR:
        res = this.math && this.parseDollar(block)
        break
      case C_OPEN_BRACKET:
        res = this.parseOpenBracket(block)
        break
      case C_BANG:
        res = this.parseBang(block)
        break
      case C_CLOSE_BRACKET:
        res = this.parseCloseBracket(block)
        break
      case C_LESSTHAN:
        res = this.parseAutolink(block) || this.parseHtmlTag(block)
        break
      case C_AMPERSAND:
        res = this.parseEntity(block)
        break
      default:
        res = this.parseString(block)
        break
    }
    if (!res) {
      this.pos += 1
      block.appendChild(text(String.fromCharCode(c)))
    }
    return true
  }

  parse(content: string): INode {
    const root = new INode("root")
    this.subject = content.trim()
    this.pos = 0
    this.delimiters = null
    this.brackets = null
    this.tickRuns = null
    while (this.parseInline(root)) {}
    this.processEmphasis(null)
    return root
  }
}

const sharedParser = new InlineParser()
const EMPTY_REFMAP: ReadonlyMap<string, ReferenceDef> = new Map()

/** Parse a link reference definition at the start of `s` into `refmap`; returns the number of characters consumed */
export function parseReference(s: string, refmap: RefMap): number {
  return sharedParser.parseReference(s, refmap)
}

export function parseInlines(raw: string, options: InlineParseOptions = {}): InlineNode[] {
  const gfm = options.gfm !== false
  const math = options.math !== false
  const src = raw.trim()
  if (!src) return []
  if (!isSpecialFastPath(src, gfm, math)) return [{ type: "text", text: src }]

  const p = sharedParser
  p.refmap = options.defs ?? EMPTY_REFMAP
  p.gfm = gfm
  p.math = math
  p.reMain = gfm ? (math ? reMainGfmMath : reMainGfm) : math ? reMainMath : reMainCore
  p.unresolvedRefs = options.unresolvedRefs
  p.usedRefs = options.usedRefs
  const root = p.parse(src)
  return convertChildren(root, gfm, false)
}
