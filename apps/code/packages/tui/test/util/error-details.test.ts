import { expect, test } from "bun:test"
import { errorDetails } from "../../src/util/error-details"

test("copy and investigation include the plugin context and matching log reference", () => {
  const result = errorDetails({
    title: "Server plugin: example",
    error: "Plugin failed to load",
    context: "Status: failed\nRuntime: server\nSource: /project/plugin.ts",
    diagnosticRef: "err_a1b2c3d4",
  })
  expect(result.text).toBe(
    "Server plugin: example\nStatus: failed\nRuntime: server\nSource: /project/plugin.ts\nErreur : Plugin failed to load\nRéférence : err_a1b2c3d4",
  )
  expect(result.prompt).toContain(result.text)
  expect(result.prompt).toContain("correspondant à la référence err_a1b2c3d4")
  expect(result.prompt).toContain("Si les journaux serveur ne sont pas accessibles")
  expect(result.prompt).toContain("N’exposez aucun secret.")
})

test("errors without a reference still have useful copy and investigation text", () => {
  const result = errorDetails({ title: "MCP server: example", error: "Connection refused" })
  expect(result.text).toBe("MCP server: example\nErreur : Connection refused")
  expect(result.prompt).toContain(result.text)
  expect(result.prompt).not.toContain("correspondant à la référence")
  expect(result.text).not.toContain("undefined")
})
