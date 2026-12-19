import { describe, expect, test } from "bun:test"
import { consoleReturnWindow } from "./deep-links"

describe("Console return deep links", () => {
  test("reads the originating Desktop window", () => {
    expect(consoleReturnWindow("maicli://console/authorized?window=window-a")).toBe("window-a")
    expect(consoleReturnWindow("mai-code://console/authorized?window=window-a")).toBe("window-a")
    expect(consoleReturnWindow("mai-code://console/authorized?window=window%20b")).toBe("window b")
  })

  test("rejects unrelated and malformed links", () => {
    expect(consoleReturnWindow("maicli://console/other?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("mai-code://console/other?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("mai-code://other/authorized?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("https://console/authorized?window=window-a")).toBeUndefined()
    expect(consoleReturnWindow("not a url")).toBeUndefined()
    expect(consoleReturnWindow("mai-code://console/authorized")).toBeUndefined()
  })
})
