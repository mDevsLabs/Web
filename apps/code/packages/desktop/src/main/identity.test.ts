import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "mAI Code Dev",
    appID: "app.mai.officiel.code.dev",
    appUserModelID: "app.mai.officiel.code.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "mAI Code Beta",
    appID: "app.mai.officiel.code.beta",
    appUserModelID: "app.mai.officiel.code.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "mAI Code",
    appID: "app.mai.officiel.code",
    appUserModelID: "app.mai.officiel.code",
  },
  {
    channel: "local",
    packaged: false,
    appName: "mAI Code Dev",
    appID: "app.mai.officiel.code.dev",
    appUserModelID: "app.mai.officiel.code.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "mAI Code Dev",
    appID: "app.mai.officiel.code.dev",
    appUserModelID: "app.mai.officiel.code.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\app.mai.officiel.code.dev\\MaiCode Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "app.mai.officiel.code.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "APP.MAI.OFFICIEL.CODE.DEV", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "app.mai.officiel.code.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "app.mai.officiel.code.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "app.mai.officiel.code.dev", installedExe)).toBe(expected)
})
