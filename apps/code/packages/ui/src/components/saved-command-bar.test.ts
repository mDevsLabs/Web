import { describe, expect, test } from "bun:test"
import { sortSavedCommands, type SavedCommandItem } from "./saved-command-bar"

describe("sortSavedCommands", () => {
  test("places pinned commands first while preserving relative order", () => {
    const items: SavedCommandItem[] = [
      { id: "a", label: "Build", command: "bun run build" },
      { id: "b", label: "Typecheck", command: "bun run typecheck", pinned: true },
      { id: "c", label: "Lint", command: "bun run lint" },
      { id: "d", label: "Tests", command: "bun test", pinned: true },
    ]
    expect(sortSavedCommands(items).map((item) => item.id)).toEqual(["b", "d", "a", "c"])
  })
})
