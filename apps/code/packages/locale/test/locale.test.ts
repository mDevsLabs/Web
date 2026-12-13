import { describe, expect, test } from "bun:test"
import {
  LOCALES,
  clearCookie,
  cookie,
  detectFromAcceptLanguage,
  detectFromLanguages,
  dir,
  fromPathname,
  label,
  localeFromCookieHeader,
  parseLocale,
  strip,
  tag,
} from "../src/index"

describe("locale metadata", () => {
  test("every locale has an endonym, a BCP 47 tag and a direction", () => {
    expect(LOCALES).toEqual(["fr"])
    expect(label("fr")).toBe("Français")
    expect(tag("fr")).toBe("fr")
    expect(dir("fr")).toBe("ltr")
  })
})

describe("locale paths", () => {
  test("reads the locale from the first path segment", () => {
    expect(fromPathname("/fr/desktop")).toBe("fr")
    expect(fromPathname("fr/docs")).toBe("fr")
    expect(fromPathname("/de/desktop")).toBeNull()
    expect(fromPathname("/docs")).toBeNull()
    expect(parseLocale("fr")).toBe("fr")
    expect(parseLocale("en")).toBeNull()
    expect(parseLocale("FR")).toBeNull()
    expect(parseLocale(undefined)).toBeNull()
  })

  test("strips the locale prefix and keeps the rest of the address", () => {
    expect(strip("/fr")).toBe("/")
    expect(strip("/fr/desktop?x=1")).toBe("/desktop?x=1")
    expect(strip("fr/docs/agents")).toBe("/docs/agents")
    expect(strip("/docs")).toBe("/docs")
  })
})

describe("locale cookies", () => {
  test("round-trips a locale through the shared cookie", () => {
    expect(localeFromCookieHeader(`a=1; ${cookie("fr")}`)).toBe("fr")
    expect(localeFromCookieHeader(`${cookie("fr")}`)).toBe("fr")
    expect(localeFromCookieHeader("other=1")).toBeNull()
    expect(localeFromCookieHeader(null)).toBeNull()
    expect(clearCookie()).toContain("Max-Age=0")
  })
})

describe("locale detection", () => {
  test("retourne toujours fr comme langue unique", () => {
    expect(detectFromAcceptLanguage("fr-CA,fr;q=0.9,en;q=0.8")).toBe("fr")
    expect(detectFromAcceptLanguage("de-DE;q=0.5,ja;q=0.9")).toBe("fr")
    expect(detectFromAcceptLanguage("xx, *;q=0.1")).toBe("fr")
    expect(detectFromLanguages(["xx", "en-US"])).toBe("fr")
    expect(detectFromLanguages(["xx"])).toBe("fr")
  })
})
