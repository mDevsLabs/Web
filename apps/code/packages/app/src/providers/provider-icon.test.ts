import { describe, expect, test } from "bun:test"
import { providerIconID } from "./provider-icon"

describe("providerIconID", () => {
  test("résout uniquement l'icône du fournisseur mAI et ignore les fournisseurs tiers", () => {
    expect(providerIconID({ id: "mai" })).toBe("mai")
    expect(providerIconID({ id: "openai" })).toBeUndefined()
    expect(providerIconID({ id: "anthropic" })).toBeUndefined()
    expect(providerIconID({ id: "synthetic" })).toBeUndefined()
  })

  test("ignore le préfixe vendeur tiers même sur un ID composé", () => {
    expect(providerIconID({ id: "mai" }, "anthropic/claude-opus-4")).toBe("mai")
    expect(providerIconID({ id: "custom" }, "mai/mai-2")).toBe("mai")
  })
})
