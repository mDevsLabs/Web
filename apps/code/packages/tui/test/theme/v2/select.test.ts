import { expect, test } from "bun:test"
import { selectTheme, selectThemeMode, supportsThemeMode, themeModes } from "@mdevs/mai-theme/tui"
import { getMaiCodeClassicTheme } from "../../../src/theme"

test("selects complete light and dark themes independently", () => {
  const light = selectTheme(getMaiCodeClassicTheme(), "light")
  const dark = selectTheme(getMaiCodeClassicTheme(), "dark")
  expect(selectTheme(getMaiCodeClassicTheme())).toEqual(light)
  expect(light.hue).toEqual(getMaiCodeClassicTheme().light.hue)
  expect(dark.text).toEqual(getMaiCodeClassicTheme().base.text)
  expect(dark.hue).toEqual(getMaiCodeClassicTheme().dark.hue)
  expect(selectThemeMode(getMaiCodeClassicTheme(), "dark")).toEqual({ theme: dark, mode: "dark" })
})

test("selects the available mode when the requested mode is missing", () => {
  const lightOnly = { base: getMaiCodeClassicTheme().base, light: getMaiCodeClassicTheme().light } as const
  const darkOnly = { base: getMaiCodeClassicTheme().base, dark: getMaiCodeClassicTheme().dark } as const

  expect(themeModes(lightOnly)).toEqual(["light"])
  expect(themeModes(darkOnly)).toEqual(["dark"])
  expect(supportsThemeMode(lightOnly, "light")).toBeTrue()
  expect(supportsThemeMode(lightOnly, "dark")).toBeFalse()
  expect(selectThemeMode(lightOnly, "dark")).toEqual({
    theme: selectTheme(getMaiCodeClassicTheme(), "light"),
    mode: "light",
  })
  expect(selectThemeMode(darkOnly, "light")).toEqual({
    theme: selectTheme(getMaiCodeClassicTheme(), "dark"),
    mode: "dark",
  })
})
