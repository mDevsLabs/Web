import { access, unlink } from "node:fs/promises"
import http from "node:http"
import { getCACertificates, setDefaultCACertificates } from "node:tls"
import { readSessionTokenFromHandoff, sanitizeThirdPartyProviderEnv } from "@mdevs/mai-auth"
import { app, shell } from "electron"
import { Effect, Path } from "effect"
import { APP_USER_MODEL_ID } from "../constants"
import { isCollidingDevShortcut } from "../identity"
import { DesktopPaths } from "../paths"
import { getUserShell, loadShellEnv } from "../service/shell-env"
import { registerRendererProtocol, setDockIcon, setProtocolReporter } from "../windows"
import { scoped } from "../native/logging"
import { applySpellcheck, spellcheckMenuItems } from "../native/spellcheck"
import { nativeT } from "../native/translations"

// electron-context-menu attaches to every existing and future window, so it can load once the first
// window is up instead of holding up startup with its dependency tree.
export const installContextMenu = Effect.gen(function* () {
  const { default: contextMenu } = yield* Effect.promise(() => import("electron-context-menu"))
  contextMenu({
    showSaveImageAs: true,
    showLookUpSelection: false,
    showSearchWithGoogle: false,
    // Getters, because electron-context-menu reads the labels each time the menu opens.
    labels: {
      get cut() {
        return nativeT("desktop.menu.cut")
      },
      get copy() {
        return nativeT("desktop.menu.copy")
      },
      get paste() {
        return nativeT("desktop.menu.paste")
      },
      get selectAll() {
        return nativeT("desktop.menu.selectAll")
      },
    },
    append: (_actions, params) => (params.isEditable ? spellcheckMenuItems() : []),
  })
})

let initialXdgStateHome: string | undefined

export const prepareApplicationEnvironment = Effect.gen(function* () {
  const userShell = process.platform === "win32" ? null : getUserShell()
  const [shellEnv] = yield* Effect.all(
    [userShell ? loadShellEnv(userShell) : Effect.succeed(null), loadSystemCertificates],
    { concurrency: "unbounded" },
  )
  yield* Effect.sync(() => {
    if (!shellEnv) return
    const currentToken = process.env.MAI_SESSION_TOKEN
    // Ne supprime pas XDG_STATE_HOME s'il a été explicitement posé par configureApplication ou isolatedServer.
    if (
      !shellEnv.XDG_STATE_HOME &&
      initialXdgStateHome !== undefined &&
      process.env.XDG_STATE_HOME === initialXdgStateHome &&
      !process.env.MAI_CODE_DESKTOP_REUSE_SERVICE_FILE &&
      !process.env.MAI_CODE_DESKTOP_TEST_ROOT &&
      process.env.MAI_CODE_TEST_ONBOARDING !== "1"
    ) {
      delete process.env.XDG_STATE_HOME
    }
    for (const [key, value] of Object.entries(shellEnv)) {
      if (process.env[key] === undefined) process.env[key] = value
    }
    if (shellEnv.PATH) process.env.PATH = shellEnv.PATH
    // Réapplique le nettoyage après le chargement du shell au cas où des clés tierces y figurent.
    sanitizeThirdPartyProviderEnv(process.env)
    if (currentToken) process.env.MAI_SESSION_TOKEN = currentToken
  })
})

export const preferApplicationEnvironment = Effect.sync(() => {
  initialXdgStateHome = process.env.XDG_STATE_HOME
  const inheritedToken = process.env.MAI_SESSION_TOKEN
  Object.assign(process.env, {
    MAI_CODE_EXPERIMENTAL_ICON_DISCOVERY: "true",
    MAI_CODE_EXPERIMENTAL_FILEWATCHER: "true",
    MAI_CODE_CLIENT: "desktop",
  })
  // Garantit qu'aucune clé API fournisseur tierce du shell utilisateur ne fuie dans mAICLI ni ses sous-processus.
  sanitizeThirdPartyProviderEnv(process.env)
  const handoff = readSessionTokenFromHandoff({ argv: process.argv.slice(1), env: process.env })
  if (handoff.valid && handoff.token) {
    process.env.MAI_SESSION_TOKEN = handoff.token
  } else if (inheritedToken) {
    process.env.MAI_SESSION_TOKEN = inheritedToken
  }
})

export const prepareDesktop = Effect.gen(function* () {
  const path = yield* Path.Path
  const paths = yield* DesktopPaths.resolve

  if (app.isPackaged || process.env.MAI_CODE_DESKTOP_DISABLE_PROTOCOL_REGISTRATION !== "1") {
    app.setAsDefaultProtocolClient("maicli")
    app.setAsDefaultProtocolClient("mai-code")
  }
  const runFork = Effect.runForkWith(yield* Effect.context())
  setProtocolReporter((level, message, data) =>
    runFork(scoped("protocol", level === "error" ? Effect.logError(message, data) : Effect.logWarning(message, data))),
  )
  registerRendererProtocol(paths.rendererRoot)
  setDockIcon(path, paths)
  applySpellcheck()
  yield* removeCollidingDevShortcut
})

// Earlier unpackaged dev runs shared `app.mai.officiel.code.dev`, so Electron's Windows toast
// activator wrote a Start Menu `Electron.lnk` that shadows the installed MaiCode Dev shortcut and
// routes notification clicks to bare `electron.exe`. Remove it if it still claims this channel's AUMID.
const removeCollidingDevShortcut = Effect.gen(function* () {
  if (process.platform !== "win32" || !app.isPackaged) return

  const path = yield* Path.Path

  const shortcutPath = path.join(
    app.getPath("appData"),
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
    "Electron.lnk",
  )

  const exists = yield* Effect.tryPromise(() => access(shortcutPath)).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  )

  if (!exists) return

  const shortcut = yield* Effect.try(() => shell.readShortcutLink(shortcutPath)).pipe(
    Effect.orElseSucceed(() => undefined),
  )

  if (!shortcut || !isCollidingDevShortcut(shortcut, APP_USER_MODEL_ID, process.execPath)) return

  yield* Effect.tryPromise(() => unlink(shortcutPath)).pipe(
    Effect.andThen(
      Effect.logInfo("removed colliding Electron Start Menu shortcut", {
        shortcutPath,
        target: shortcut.target,
        appUserModelID: APP_USER_MODEL_ID,
      }),
    ),
    Effect.catch((error) => Effect.logWarning("failed to remove colliding Electron Start Menu shortcut", { error })),
  )
})

export const loadProxyEnvironment = Effect.gen(function* () {
  yield* Effect.try(() => {
    ensureLoopbackNoProxy()
    // SAFETY: Electron 41.2 ships a Node with http.setGlobalProxyFromEnv, which the current @types/node lacks.
    const proxyAwareHttp = http as typeof http & { setGlobalProxyFromEnv(): void }
    proxyAwareHttp.setGlobalProxyFromEnv()
  }).pipe(Effect.catch((error) => Effect.logWarning("failed to load proxy environment", { error })))
})

const loadSystemCertificates = Effect.try({
  try: () => {
    setDefaultCACertificates([...new Set([...getCACertificates("default"), ...getCACertificates("system")])])
  },
  catch: (error) => error,
}).pipe(Effect.catch((error) => Effect.logWarning("failed to load system certificates", { error })))

// Bun reads lowercase `no_proxy` alone whenever it is set, so both spellings get the same merged list.
function ensureLoopbackNoProxy() {
  const noProxy = [
    ...new Set(
      [process.env.NO_PROXY, process.env.no_proxy, "127.0.0.1,localhost,::1"].flatMap((value) =>
        (value ?? "").split(",").flatMap((entry) => entry.trim() || []),
      ),
    ),
  ].join(",")

  process.env.NO_PROXY = noProxy
  process.env.no_proxy = noProxy
}
