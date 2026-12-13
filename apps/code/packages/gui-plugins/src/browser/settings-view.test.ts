import { expect, test } from "bun:test"
import fr from "./i18n/fr"
import { accessSummary, ADVANCED_ENTRIES, advancedOpen, unvettedSource, verdict } from "./settings-view"

test("Advanced is closed until the person opens it, and a search hit inside it shows it open", () => {
  expect(advancedOpen(undefined, undefined)).toBe(false)
  expect(advancedOpen(false, undefined)).toBe(false)
  expect(advancedOpen(true, undefined)).toBe(true)
  // Every row that moved into Advanced opens it when settings search reveals it.
  ADVANCED_ENTRIES.forEach((entry) => expect(advancedOpen(false, entry)).toBe(true))
  // A hit on a row of the first screen leaves it closed.
  expect(advancedOpen(false, "settings-browser-links")).toBe(false)
  expect(advancedOpen(false, "settings-browser-import")).toBe(false)
  expect(advancedOpen(false, "settings-browser-extensions")).toBe(false)
})

test.each([
  ["supported", "Fonctionne ici"],
  ["partial", "Partiellement prise en charge"],
  ["unsupported", "Non prise en charge"],
] as const)("an extension that is %s reads %p", (level, line) => {
  expect(fr[verdict(level)]).toBe(line)
})

test.each([
  [["allSites", "cookies", "activity"], "Peut lire et modifier tous les sites web que vous visitez."],
  [["someSites", "clipboard"], "Peut lire et modifier les pages sur certains sites."],
  [["cookies", "activity"], "Peut voir et modifier vos sessions de connexion."],
  [["activity"], "Peut voir les pages que vous visitez."],
  [["clipboard"], "Peut lire ce que vous copiez."],
  [[], "Ne demande pas à lire vos pages."],
] as const)("what %j can do is said in one sentence", (access, sentence) => {
  expect(fr[accessSummary(access)]).toBe(sentence)
})

// Developer folders have no store or browser behind them, so the confirmation notes that; store and browser copies don't.
test.each([
  ["chrome", undefined],
  ["edge", undefined],
  ["browser", undefined],
  ["folder", "Depuis un dossier sur cet ordinateur. Aucune boutique n’a vérifié cette copie."],
] as const)("an extension from %s notes its source only when loaded from a folder", (source, sentence) => {
  const key = unvettedSource(source)

  expect(key ? fr[key] : undefined).toBe(sentence)
})

test("access to every website is said in those words", () => {
  expect(fr[accessSummary(["allSites"])]).toContain("tous les sites web")
  expect(fr[accessSummary(["someSites"])]).not.toContain("tous les")
})
