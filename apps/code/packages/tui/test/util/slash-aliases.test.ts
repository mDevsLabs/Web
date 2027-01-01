import { describe, expect, test } from "bun:test"
import {
  EXIT_BARE_WORDS,
  EXIT_SLASH_ALIASES,
  getSlashAliases,
  isExitBareWord,
  isExitCommandInput,
  isExitSlashInput,
} from "../../src/util/slash-aliases"

describe("slash-aliases", () => {
  test("recognizes FR/EN bare exit words without false positives on longer sentences", () => {
    for (const word of EXIT_BARE_WORDS) {
      expect(isExitBareWord(word)).toBe(true)
      expect(isExitBareWord(`  ${word.toUpperCase()}  `)).toBe(true)
      expect(isExitCommandInput(word)).toBe(true)
    }
    expect(isExitBareWord("sortie de secours")).toBe(false)
    expect(isExitBareWord("quitter la session maintenant")).toBe(false)
    expect(isExitBareWord("")).toBe(false)
  })

  test("recognizes slash exit synonyms and vim quit commands", () => {
    for (const alias of ["exit", ...EXIT_SLASH_ALIASES]) {
      expect(isExitSlashInput(`/${alias}`)).toBe(true)
      expect(isExitSlashInput(`/${alias.toUpperCase()}`)).toBe(true)
      expect(isExitCommandInput(`/${alias}`)).toBe(true)
    }
    expect(isExitSlashInput(":q")).toBe(true)
    expect(isExitSlashInput(":wq")).toBe(true)
    expect(isExitSlashInput("/quit extra-arg")).toBe(false)
    expect(isExitSlashInput("/login")).toBe(false)
  })

  test("provides extended synonyms for exit, login, logout, usage, settings and update", () => {
    expect(getSlashAliases("exit")).toContain("sortie")
    expect(getSlashAliases("exit")).toContain("partir")
    expect(getSlashAliases("login")).toContain("connexion")
    expect(getSlashAliases("logout")).toContain("deconnexion")
    expect(getSlashAliases("usage")).toContain("quotas")
    expect(getSlashAliases("settings")).toContain("parametres")
    expect(getSlashAliases("update")).toContain("upgrade")
    expect(getSlashAliases("exit", ["sortir", "custom-alias"])).toContain("custom-alias")
  })
})
