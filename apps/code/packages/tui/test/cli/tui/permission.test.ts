import { expect, test } from "bun:test"
import { permissionSemanticLabel } from "../../../src/routes/session/permission"

test("uses the permission action when a surface has no display title", () => {
  expect(permissionSemanticLabel("shell")).toBe("Permission requise : shell")
  expect(permissionSemanticLabel("edit", "Modifier fixture.txt")).toBe("Permission requise : Modifier fixture.txt")
})
