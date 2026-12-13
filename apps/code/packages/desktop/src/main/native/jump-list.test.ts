import { afterEach, expect, test } from "bun:test"
import { DESKTOP_NATIVE_FRENCH } from "@mdevs/mai-app/i18n/desktop-native"
import { jumpList, jumpTask } from "./jump-list"
import { setNativeTranslations } from "./translations"

const program = "C:\\Program Files\\mAI Code\\mAI Code.exe"

const tasks = () => jumpList(program).flatMap((category) => category.items ?? [])

afterEach(() => setNativeTranslations({ locale: "fr", messages: { ...DESKTOP_NATIVE_FRENCH } }))

test("each task starts the app with a flag that a second instance reads back as that task", () => {
  const read = tasks().map((item) => [item.title, jumpTask([program, "--allow-file-access-from-files", item.args!])])
  expect(read).toEqual([
    ["Nouvelle session", "new-session"],
    ["Nouvelle fenêtre", "new-window"],
  ])
  expect(jumpTask([program, "mai-code://open-project?directory=C:\\repo"])).toBeUndefined()
})

test("task titles follow the app language", () => {
  setNativeTranslations({
    locale: "fr",
    messages: {
      ...DESKTOP_NATIVE_FRENCH,
      "desktop.menu.newSession": "Démarrer une session",
      "desktop.menu.newWindow": "Ouvrir une fenêtre",
    },
  })
  expect(tasks().map((item) => item.title)).toEqual(["Démarrer une session", "Ouvrir une fenêtre"])
})
