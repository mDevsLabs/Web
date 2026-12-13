import { describe, expect, test } from "bun:test"
import {
  createDesktopNativeBundle,
  DESKTOP_NATIVE_FRENCH,
  DESKTOP_NATIVE_KEYS,
  DESKTOP_NATIVE_LOCALES,
  DESKTOP_NATIVE_LOCALE_TAGS,
  detectDesktopNativeLocale,
  DESKTOP_NATIVE_MAX_PAYLOAD_BYTES,
  formatDesktopNativeMessage,
  parseDesktopNativeBundle,
} from "./desktop-native"

describe("desktop native translations", () => {
  test("keeps French native labels attached to their actions", async () => {
    const { dict } = await import("./fr")
    const bundle = createDesktopNativeBundle("fr", (key) => dict[key] ?? DESKTOP_NATIVE_FRENCH[key])

    expect(bundle.messages["desktop.menu.app"]).toBe("mAI Code")
    expect(bundle.messages["desktop.menu.installCli"]).toBe("Installer la CLI…")
    expect(bundle.messages["desktop.menu.supportForum"]).toBe("Forum d’entraide")
    expect(bundle.messages["desktop.cli.installed.title"]).toBe("CLI installée")
    expect(bundle.messages["desktop.onboarding.defaultProject"]).toBe("Projet par défaut")
    expect(bundle.messages["desktop.picker.error.sizeLimit"]).toContain("{{limit}}")
    expect(parseDesktopNativeBundle(bundle)).toEqual(bundle)
  })

  test("accepts the exact typed bundle", () => {
    const bundle = createDesktopNativeBundle("fr", (key) => DESKTOP_NATIVE_FRENCH[key])
    expect(parseDesktopNativeBundle(bundle)).toEqual(bundle)
  })

  test("rejects unsupported locales and mismatched key sets", () => {
    const bundle = createDesktopNativeBundle("fr", (key) => DESKTOP_NATIVE_FRENCH[key])
    expect(parseDesktopNativeBundle({ ...bundle, locale: "fr-FR" })).toBeUndefined()
    expect(
      parseDesktopNativeBundle({
        ...bundle,
        messages: Object.fromEntries(DESKTOP_NATIVE_KEYS.slice(1).map((key) => [key, bundle.messages[key]])),
      }),
    ).toBeUndefined()
    expect(parseDesktopNativeBundle({ ...bundle, messages: { ...bundle.messages, extra: "no" } })).toBeUndefined()
    expect(
      parseDesktopNativeBundle({
        ...bundle,
        messages: { ...bundle.messages, [DESKTOP_NATIVE_KEYS[0]]: "x".repeat(DESKTOP_NATIVE_MAX_PAYLOAD_BYTES) },
      }),
    ).toBeUndefined()
    expect(
      parseDesktopNativeBundle({ ...bundle, messages: { ...bundle.messages, [DESKTOP_NATIVE_KEYS[0]]: 1 } }),
    ).toBeUndefined()
  })

  test("interpolates native templates without changing unknown placeholders", () => {
    expect(formatDesktopNativeMessage("{{known}} {{unknown}}", { known: "yes" })).toBe("yes {{unknown}}")
  })
})

describe("desktop native locale detection", () => {
  test("always resolves French regardless of input language tags", () => {
    expect(detectDesktopNativeLocale(["not_a_locale", "fr-FR"])).toBe("fr")
    expect(detectDesktopNativeLocale(["eo", "de-DE"])).toBe("fr")
    expect(detectDesktopNativeLocale(["en-US"])).toBe("fr")
    expect(detectDesktopNativeLocale(["zh-TW"])).toBe("fr")
    expect(detectDesktopNativeLocale(["ar"])).toBe("fr")
  })
})

describe("desktop native ICU data", () => {
  test("accepts every locale in standard Intl formatters", () => {
    for (const locale of DESKTOP_NATIVE_LOCALES) {
      const tag = DESKTOP_NATIVE_LOCALE_TAGS[locale]
      expect(() => new Intl.Locale(tag), `${locale} locale`).not.toThrow()
      expect(() => new Intl.NumberFormat(tag), `${locale} number`).not.toThrow()
      expect(() => new Intl.DateTimeFormat(tag), `${locale} date`).not.toThrow()
      expect(() => new Intl.PluralRules(tag), `${locale} plural`).not.toThrow()
      expect(() => new Intl.ListFormat(tag), `${locale} list`).not.toThrow()
      expect(() => new Intl.DisplayNames(tag, { type: "language" }), `${locale} names`).not.toThrow()
      expect(() => new Intl.Segmenter(tag), `${locale} segmenter`).not.toThrow()
    }
  })
})
