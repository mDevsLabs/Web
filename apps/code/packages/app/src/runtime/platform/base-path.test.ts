import { describe, expect, test } from "bun:test"
import { normalizeBasePath, stripBasePath, withBasePath } from "./base-path"

describe("normalizeBasePath", () => {
  test("is empty at the root", () => {
    expect(normalizeBasePath(undefined)).toBe("")
    expect(normalizeBasePath("/")).toBe("")
    expect(normalizeBasePath("")).toBe("")
  })

  test("has a leading slash and no trailing slash", () => {
    expect(normalizeBasePath("/mai/")).toBe("/mai")
    expect(normalizeBasePath("mai")).toBe("/mai")
    expect(normalizeBasePath("//a/b//")).toBe("/a/b")
  })
})

describe("withBasePath", () => {
  test("leaves paths alone at the root", () => {
    expect(withBasePath("/new-session?x=1", "")).toBe("/new-session?x=1")
  })

  test("prefixes paths with the base", () => {
    expect(withBasePath("/", "/mai")).toBe("/mai/")
    expect(withBasePath("/server/a/session/b#m", "/mai")).toBe("/mai/server/a/session/b#m")
  })
})

describe("stripBasePath", () => {
  test("leaves paths alone at the root", () => {
    expect(stripBasePath("/new-session", "")).toBe("/new-session")
  })

  test("removes the base", () => {
    expect(stripBasePath("/mai", "/mai")).toBe("/")
    expect(stripBasePath("/mai/", "/mai")).toBe("/")
    expect(stripBasePath("/mai?draftId=1", "/mai")).toBe("/?draftId=1")
    expect(stripBasePath("/mai/new-session#top", "/mai")).toBe("/new-session#top")
  })

  test("keeps paths outside the base", () => {
    expect(stripBasePath("/mai-other/x", "/mai")).toBe("/mai-other/x")
    expect(stripBasePath("/elsewhere", "/mai")).toBe("/elsewhere")
  })

  test("round-trips with withBasePath", () => {
    for (const path of ["/", "/new-session", "/server/a/session/b?q=1#h"])
      expect(stripBasePath(withBasePath(path, "/mai"), "/mai")).toBe(path)
  })
})
