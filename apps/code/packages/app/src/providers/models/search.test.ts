import { expect, test } from "bun:test"
import { matchesModelSearch, modelSearchFields, rankModelSearch, scoreModelSearch } from "./search"

test.each([
  ["gpt 5", ["GPT-5.5"], true],
  ["gpt-5", ["GPT-5.5"], true],
  ["gpt5", ["GPT-5.5"], true],
  ["open ai", ["GPT-5.5", "gpt-5.5", "OpenAI"], true],
  ["gpt 5", ["GPT-5.5", "gpt-5.5", "OpenAI"], true],
  ["openai gpt 5", ["GPT-5.5", "gpt-5.5", "OpenAI"], true],
  ["réflexion vision", ["mAI 2.5", "mai-2.5", "mAI", "raisonnement", "reflexion", "vision"], true],
  ["sont", ["Claude Sonnet 4.6", "claude-sonnet-4-6", "Anthropic"], true],
  ["claude", ["GPT-5.5", "gpt-5.5", "OpenAI"], false],
])("matchesModelSearch(%p, %p) is %p", (query, fields, expected) => {
  expect(matchesModelSearch(query, fields)).toBe(expected)
})

test("rankModelSearch privilégie les correspondances exactes puis par préfixe et mot-clé", () => {
  const items = [
    {
      id: "mai-2.5-opal",
      name: "mAI 2.5 Opal",
      provider: { id: "mai", name: "mAI" },
      cost: { input: 3 },
      variants: { high: {} },
    },
    { id: "mini-mai-2", name: "mAI 2 Mini", provider: { id: "mai", name: "mAI" }, cost: { input: 0 } },
    {
      id: "mai-2",
      name: "mAI 2",
      provider: { id: "mai", name: "mAI" },
      cost: { input: 2 },
      capabilities: { input: { image: true } },
    },
  ]

  expect(rankModelSearch("mai 2", items, modelSearchFields).map((item) => item.id)).toEqual([
    "mai-2",
    "mini-mai-2",
    "mai-2.5-opal",
  ])
  expect(rankModelSearch("gratuit", items, modelSearchFields)).toEqual([])
  expect(rankModelSearch("raisonnement", items, modelSearchFields).map((item) => item.id)).toEqual(["mai-2.5-opal"])
  expect(rankModelSearch("vision", items, modelSearchFields).map((item) => item.id)).toEqual(["mai-2"])
  expect(scoreModelSearch("inexistant", ["mAI 2"])).toBeUndefined()
})
