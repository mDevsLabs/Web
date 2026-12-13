import { expect, test } from "bun:test"
import { accountSection, pickerSections, signInAccounts, splitFreeModels } from "./picker-sections"

const provider = (id: string, name: string, integrationID = id) => ({ id, name, integrationID })

// Names are opaque display values: nothing about the sections depends on them.
const root = provider("mai", "xyz", "mai")

const go = provider("mai-go", "Foo", "mai")

const google = provider("console-google", "Bar / Baz", "mai")

const anthropic = provider("anthropic", "Qux")

const model = (p: { id: string; name: string; integrationID: string }, id: string, input = 1) => ({
  id,
  provider: p,
  cost: { input },
})

const pickle = model(root, "big-pickle", 0)

const opus = model(root, "claude-opus")

const kimi = model(go, "kimi")

const gemini = model(google, "gemini")

const sonnet = model(anthropic, "sonnet")

const groups = [
  { category: "mai-go", items: [kimi] },
  { category: "mai", items: [pickle, opus] },
  { category: "anthropic", items: [sonnet] },
  { category: "console-google", items: [gemini] },
]

const sections = (
  input: {
    groups?: typeof groups
    favorites?: (typeof pickle)[]
    recent?: (typeof pickle)[]
    searching?: boolean
  } = {},
) =>
  pickerSections({
    groups: input.groups ?? groups,
    favorites: input.favorites ?? [],
    recent: input.recent ?? [],
    searching: input.searching ?? false,
  })

test("lists every provider as its own section in the catalog's order without a free group", () => {
  const list = sections()
  expect(list.map((section) => section.key)).toEqual(["mai-go", "mai", "anthropic", "console-google"])
  expect(list[1].items).toEqual([pickle, opus])
})

test("a favorite model keeps provider sections intact and disappears from favorites while searching", () => {
  expect(sections({ favorites: [pickle] }).map((section) => section.key)).toEqual([
    "favorite",
    "mai-go",
    "mai",
    "anthropic",
    "console-google",
  ])
  expect(sections({ favorites: [pickle], searching: true }).map((section) => section.key)).toEqual([
    "mai-go",
    "mai",
    "anthropic",
    "console-google",
  ])
})

test("splitFreeModels keeps all provider groups unchanged without separating free models", () => {
  expect(splitFreeModels(groups).free).toBeUndefined()
  expect(splitFreeModels([{ category: "mai", items: [pickle] }])).toEqual({
    groups: [{ category: "mai", items: [pickle] }],
    free: undefined,
  })
  expect(splitFreeModels([{ category: "anthropic", items: [sonnet] }])).toEqual({
    groups: [{ category: "anthropic", items: [sonnet] }],
    free: undefined,
  })
})

test("omits hidden models from Favorites and Recent when they are absent from visible groups", () => {
  const visibleGroups = [
    { category: "mai-go", items: [kimi] },
    { category: "anthropic", items: [sonnet] },
  ]

  const partial = sections({
    groups: visibleGroups,
    favorites: [opus, sonnet],
    recent: [pickle, kimi],
  })

  expect(partial.map((section) => [section.key, section.items.map((item) => item.id)])).toEqual([
    ["favorite", ["sonnet"]],
    ["recent", ["kimi"]],
  ])

  const allHidden = sections({
    groups: visibleGroups,
    favorites: [opus],
    recent: [pickle],
  })

  expect(allHidden.map((section) => section.key)).toEqual(["mai-go", "anthropic"])
})

test("the account header goes on MaiCode's or Go's first section, whichever is still listed", () => {
  expect(accountSection(sections())).toBe("mai-go")
  expect(accountSection(sections({ groups: groups.filter((group) => group.category !== "mai-go") }))).toBe("mai")
  // All of MaiCode's paid models moved to Favorites and Go is not listed: no provider section can carry it.
  expect(
    accountSection(sections({ groups: groups.filter((group) => group.category !== "mai-go"), favorites: [opus] })),
  ).toBeUndefined()
  expect(accountSection(sections({ groups: [{ category: "mai-go", items: [kimi] }], searching: true }))).toBe("mai-go")
})

test("the account menu lists only sign-in accounts, and none while an API key is active", () => {
  const account = (id: string, method: "oauth" | "key") => ({ type: "credential" as const, id, method, label: id })
  const personal = account("personal", "oauth")
  const key = account("key", "key")
  const acme = account("acme", "oauth")

  expect(signInAccounts([personal, key, acme])).toEqual([personal, acme])
  expect(signInAccounts([personal, key])).toEqual([personal])
  expect(signInAccounts([key, personal])).toEqual([])
  expect(signInAccounts([])).toEqual([])
})
