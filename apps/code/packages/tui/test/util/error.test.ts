import { describe, expect, test } from "bun:test"
import { errorFormat, errorMessage, formatDisplayError, formatSessionError } from "../../src/util/error"

describe("util.error", () => {
  test("formats native Error instances", () => {
    const err = new Error("boom")
    expect(errorMessage(err)).toBe("boom")
    expect(errorFormat(err)).toContain("boom")
  })

  test("extracts message from record-like values", () => {
    const err = { message: "bad input", code: "E_BAD" }
    expect(errorMessage(err)).toBe("bad input")
  })

  test("never returns bare {} for opaque object errors", () => {
    expect(errorFormat({})).not.toBe("{}")
    expect(errorFormat({})).toContain("no message")

    class OpaqueError {}
    const opaque = new OpaqueError()
    Object.defineProperty(opaque, "secret", { value: "hidden", enumerable: false })
    expect(errorFormat(opaque)).not.toBe("{}")
    expect(errorFormat(opaque)).toContain("OpaqueError")
  })

  test("handles opaque throwables with custom toString", () => {
    const err = {
      toString() {
        return "ResolveMessage: Cannot resolve module"
      },
    }

    expect(errorMessage(err)).toBe("ResolveMessage: Cannot resolve module")
  })

  test("unwraps JSON envelopes and removes redundant Error prefixes in French", () => {
    expect(formatDisplayError('Error: {"error":{"type":"ProviderError","message":"Corps invalide."}}')).toBe(
      "Corps invalide.",
    )
    expect(formatSessionError("Error: Le corps de la requête doit être un JSON valide.")).toBe(
      "Erreur : Le corps de la requête doit être un JSON valide.",
    )
    expect(formatSessionError("Erreur : Session expirée")).toBe("Erreur : Session expirée")
  })
})
