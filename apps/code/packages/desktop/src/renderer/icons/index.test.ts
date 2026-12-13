import { describe, expect, test } from "bun:test"
import { DESKTOP_ICONS, DESKTOP_ICON_SOURCES, registerDesktopIcons } from "./index"

function withMockDomParser<T>(fn: () => T): T {
  const prevParser = globalThis.DOMParser
  const prevDocument = globalThis.document
  if (typeof prevParser !== "undefined" && typeof prevDocument !== "undefined") return fn()

  class MockElement {
    tagName = "svg"
    innerHTML = ""
    childNodes: MockElement[] = []
    children: MockElement[] = []
    private attrs = new Map<string, string>()

    constructor(xml: string) {
      const match = xml.match(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/i)
      if (!match) {
        this.tagName = "parsererror"
        return
      }
      this.innerHTML = match[2] ?? ""
      for (const attr of match[1]?.matchAll(/([a-zA-Z0-9:-]+)="([^"]*)"/g) ?? []) {
        this.attrs.set(attr[1], attr[2])
      }
    }

    get localName() {
      return this.tagName
    }

    get namespaceURI() {
      return this.attrs.get("xmlns") ?? "http://www.w3.org/2000/svg"
    }

    get attributes() {
      return [...this.attrs.entries()].map(([name, value]) => ({ name, value }))
    }

    getAttributeNames() {
      return [...this.attrs.keys()]
    }

    hasAttribute(name: string) {
      return this.attrs.has(name)
    }

    getAttribute(name: string) {
      return this.attrs.get(name) ?? null
    }

    getElementsByTagName() {
      return []
    }

    querySelectorAll() {
      return []
    }
  }

  globalThis.DOMParser = class {
    parseFromString(xml: string) {
      return {
        documentElement: new MockElement(xml),
        querySelector: () => null,
      } as unknown as Document
    }
  } as typeof DOMParser

  if (typeof prevDocument === "undefined") {
    globalThis.document = {
      getElementById() {
        return null
      },
      body: {
        append() {},
        appendChild(item: unknown) {
          return item
        },
      },
      createDocumentFragment() {
        const nodes: unknown[] = []
        return {
          childNodes: nodes,
          append(...items: unknown[]) {
            nodes.push(...items)
          },
          appendChild(item: unknown) {
            nodes.push(item)
            return item
          },
        }
      },
      importNode(node: unknown) {
        return node
      },
      createElementNS(_ns: string, tag: string) {
        return new MockElement(`<${tag}></${tag}>`)
      },
    } as unknown as Document
  }

  try {
    return fn()
  } finally {
    globalThis.DOMParser = prevParser
    globalThis.document = prevDocument
  }
}

describe("@mdevs/mai-desktop icons (@mdevs/icons)", () => {
  test("associe chaque icône Desktop à un SVG @mdevs/icons valide", () => {
    for (const [key, iconName] of Object.entries(DESKTOP_ICONS)) {
      expect(iconName.startsWith("desktop:")).toBe(true)
      const svg = DESKTOP_ICON_SOURCES[iconName]
      expect(typeof svg).toBe("string")
      expect(svg).toContain("<svg")
      expect(svg).toContain("</svg>")
      expect(key.length).toBeGreaterThan(0)
    }
  })

  test("registerDesktopIcons retourne une fonction de désenregistrement fonctionnelle", () => {
    withMockDomParser(() => {
      const cleanup = registerDesktopIcons()
      expect(typeof cleanup).toBe("function")
      cleanup()
    })
  })
})
