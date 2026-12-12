import { describe, expect, test } from "bun:test"
import { checkMaiCodeReleaseUpdate } from "./update-check"

describe("checkMaiCodeReleaseUpdate", () => {
  test("reports available update when GitHub release tag is newer than 0.9.7", async () => {
    const result = await checkMaiCodeReleaseUpdate("0.9.7", {
      fetcher: (async () =>
        Response.json({
          tag_name: "v0.9.8",
          html_url: "https://github.com/mDevsLabs/Web/releases/tag/v0.9.8",
        })) as unknown as typeof fetch,
    })
    expect(result).toEqual({
      status: "available",
      currentVersion: "0.9.7",
      latestVersion: "0.9.8",
      url: "https://github.com/mDevsLabs/Web/releases/tag/v0.9.8",
    })
  })

  test("reports up_to_date when release matches current version", async () => {
    const result = await checkMaiCodeReleaseUpdate("0.9.7", {
      fetcher: (async () => Response.json({ tag_name: "v0.9.7" })) as unknown as typeof fetch,
    })
    expect(result).toEqual({
      status: "up_to_date",
      currentVersion: "0.9.7",
      latestVersion: "0.9.7",
    })
  })

  test("reports unavailable on network failure without throwing", async () => {
    const result = await checkMaiCodeReleaseUpdate("0.9.7", {
      fetcher: (async () => {
        throw new Error("offline")
      }) as unknown as typeof fetch,
    })
    expect(result.status).toBe("unavailable")
  })
})
