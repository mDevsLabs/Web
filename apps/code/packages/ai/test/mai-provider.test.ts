import { describe, expect, test } from "bun:test"
import manifest from "../package.json" with { type: "json" }
import * as providers from "../src/providers.js"
import { mai, model } from "../src/providers/mai.js"
import { openaiCompatible } from "../src/providers/openai-compatible.js"

describe("@mdevs/mai-ai fournisseur unique mAI", () => {
  test("n'expose aucun fournisseur tiers dans providers ou package.json exports", () => {
    expect(Object.keys(providers).sort()).toEqual([
      "Provider",
      "mai",
      "openaiCompatible",
      "openaiCompatibleResponses",
    ])
    const providerExports = Object.keys(manifest.exports).filter((entry) => entry.startsWith("./providers/"))
    expect(providerExports.every((entry) => entry.startsWith("./providers/mai") || entry.startsWith("./providers/openai-compatible"))).toBe(true)
  })

  test("construit des modèles mAI et openai-compatible sur /api/code/v1", () => {
    const m = mai({ apiKey: "jwt-test", baseURL: "https://mai.test/api/code/v1" }).model("mai-2")
    expect(m.provider).toBe("mai")
    expect(m.api.name).toBe("chat-completions")
    expect(model("mai-2-mini", { apiKey: "jwt-test" }).id).toBe("mai-2-mini")
    expect(openaiCompatible({ baseURL: "https://mai.test/api/code/v1", apiKey: "jwt-test" }).model("mai-2").api.name).toBe(
      "chat-completions",
    )
  })
})
