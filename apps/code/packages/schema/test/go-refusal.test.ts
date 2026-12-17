import { describe, expect, test } from "bun:test"
import { GoRefusal } from "../src/go-refusal.js"

const body = (metadata: unknown) => JSON.stringify({ error: { type: "permission_error", message: "…" }, metadata })

describe("GoRefusal.decode", () => {
  test("reads the standing, when Go resumes and the action MaiCode Console offers", () => {
    expect(
      GoRefusal.decode(
        body({
          workspace: "wrk_go",
          reason: "paused",
          resumesAt: "2027-01-10T00:00:00.000Z",
          action: { kind: "resume", url: "https://mai-officiel.vercel.app/console/wrk_go/go" },
        }),
      ),
    ).toEqual({
      workspace: "wrk_go",
      reason: "paused",
      resumesAt: Date.parse("2027-01-10T00:00:00.000Z"),
      action: { kind: "resume", url: "https://mai-officiel.vercel.app/console/wrk_go/go" },
      secondary: undefined,
    })
  })

  test("reads a usage limit's window, plan and both actions", () => {
    expect(
      GoRefusal.decode(
        body({
          workspace: "wrk_go",
          limitName: "5 hour",
          product: "go",
          action: { kind: "extra_usage", url: "https://mai-officiel.vercel.app/console/wrk_go/go" },
          secondary: { kind: "upgrade", url: "https://mai-officiel.vercel.app/console/wrk_go/go?upgrade=1" },
        }),
      ),
    ).toMatchObject({
      limitName: "5 hour",
      product: "go",
      action: { kind: "extra_usage" },
      secondary: { kind: "upgrade", url: "https://mai-officiel.vercel.app/console/wrk_go/go?upgrade=1" },
    })
  })

  test("reads an empty balance's source and its add balance action", () => {
    expect(
      GoRefusal.decode(
        body({
          workspace: "wrk_go",
          source: "go_balance",
          action: { kind: "add_balance", url: "https://mai-officiel.vercel.app/console/wrk_go/billing?credits=1" },
        }),
      ),
    ).toMatchObject({
      source: "go_balance",
      action: { kind: "add_balance", url: "https://mai-officiel.vercel.app/console/wrk_go/billing?credits=1" },
    })
  })

  test("drops an unknown or malformed field and keeps the rest", () => {
    expect(
      GoRefusal.decode(
        body({ workspace: "wrk_go", reason: "later", resumesAt: "soon", action: { kind: "teleport", url: "x" } }),
      ),
    ).toEqual({
      workspace: "wrk_go",
      reason: undefined,
      resumesAt: undefined,
      action: undefined,
      secondary: undefined,
    })
  })

  test("offers only actions that open MaiCode Console over HTTPS", () => {
    const action = (url: string) =>
      GoRefusal.decode(body({ reason: "ended", action: { kind: "renew", url } }))?.action?.url
    expect(action("https://mai-officiel.vercel.app/console/wrk_go/go?comeback=1")).toBe(
      "https://mai-officiel.vercel.app/console/wrk_go/go?comeback=1",
    )
    expect(action("https://dev.mai-officiel.vercel.app/console/wrk_go/go")).toBe(
      "https://dev.mai-officiel.vercel.app/console/wrk_go/go",
    )
    expect(action("https://mai-officiel.vercel.app.example.com/go")).toBeUndefined()
    expect(action("https://user:pass@mai-officiel.vercel.app/console/wrk_go/go")).toBeUndefined()
    expect(action("http://mai-officiel.vercel.app/console/wrk_go/go")).toBeUndefined()
    expect(action("javascript:alert(1)")).toBeUndefined()
  })

  test("ignores bodies without metadata and workspace IDs that aren't one", () => {
    expect(GoRefusal.decode(undefined)).toBeUndefined()
    expect(GoRefusal.decode("not json")).toBeUndefined()
    expect(GoRefusal.decode(JSON.stringify({ error: { message: "nope" } }))).toBeUndefined()
    expect(GoRefusal.decode(body({ workspace: "../../evil" }))?.workspace).toBeUndefined()
  })
})

test("GoRefusal.goPage links the workspace's Go page, or Console's own", () => {
  expect(GoRefusal.goPage("wrk_go")).toBe("https://mai-officiel.vercel.app/console/wrk_go/go")
  expect(GoRefusal.goPage(undefined)).toBe("https://mai-officiel.vercel.app/console/go")
})
