import { describe, expect, test } from "bun:test"
import path from "node:path"
import semver from "semver"
import { resolveExpectedBunVersionRange } from "../src/bun-version"

describe("resolveExpectedBunVersionRange", () => {
  test("lit engines.bun lorsque packageManager épingle pnpm", () => {
    const range = resolveExpectedBunVersionRange({
      packageManager: "pnpm@10.32.1",
      engines: { bun: "^1.4.4" },
    })

    expect(range).toBe("^1.4.4")
    expect(semver.satisfies("1.4.4", range)).toBe(true)
    expect(semver.satisfies("1.4.5", range)).toBe(true)
    expect(semver.satisfies("10.32.1", range)).toBe(false)
  })

  test("assouplit une version exacte dans engines.bun ou packageManager bun@", () => {
    expect(
      resolveExpectedBunVersionRange({
        packageManager: "pnpm@10.32.1",
        engines: { bun: "1.4.4" },
      }),
    ).toBe("^1.4.4")

    expect(
      resolveExpectedBunVersionRange({
        packageManager: "bun@1.4.4",
      }),
    ).toBe("^1.4.4")
  })

  test("échoue si aucune version Bun valide n'est déclarée", () => {
    expect(() => resolveExpectedBunVersionRange({ packageManager: "pnpm@10.32.1" })).toThrow()
    expect(() =>
      resolveExpectedBunVersionRange({ packageManager: "pnpm@10.32.1", engines: { bun: "not-a-semver" } }),
    ).toThrow()
  })

  test("accepte le package.json réel de apps/code et la version Bun courante", async () => {
    const codePkgPath = path.resolve(import.meta.dir, "../../../package.json")
    const codePkg = await Bun.file(codePkgPath).json()
    const range = resolveExpectedBunVersionRange(codePkg)

    expect(semver.satisfies(process.versions.bun, range)).toBe(true)
    expect(semver.satisfies("1.4.4", range)).toBe(true)
  })
})
