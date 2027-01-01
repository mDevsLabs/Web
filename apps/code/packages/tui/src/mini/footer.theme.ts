// Pure state/layout helpers and theme refresh controller for RunFooter.
import type { CliRenderer } from "@opentui/core"
import type { Accessor, Setter } from "solid-js"
import { footerPanelLayout } from "./footer.command"
import { footerPromptLayout } from "./footer.prompt"
import { FORM_ROWS, PERMISSION_ROWS, THEME_REFRESH_DELAYS } from "./footer.shared"
import { SUBAGENT_INSPECTOR_ROWS } from "./footer.subagent"
import { resolveRunTheme, type RunTheme } from "./theme"
import type { FooterPatch, FooterPromptRoute, FooterState, FooterView, MiniSettings, RunTuiConfig } from "./types"

export function computePatchedFooterState(prev: FooterState, next: FooterPatch): FooterState {
  const state: FooterState = {
    phase: next.phase ?? prev.phase,
    status: typeof next.status === "string" ? next.status : prev.status,
    notice: typeof next.notice === "string" ? next.notice : prev.notice,
    model: typeof next.model === "string" ? next.model : prev.model,
    usage: "usage" in next ? next.usage : prev.usage,
    first: typeof next.first === "boolean" ? next.first : prev.first,
    interrupt:
      typeof next.interrupt === "number" && Number.isFinite(next.interrupt)
        ? Math.max(0, Math.floor(next.interrupt))
        : prev.interrupt,
    exit: typeof next.exit === "number" && Number.isFinite(next.exit) ? Math.max(0, Math.floor(next.exit)) : prev.exit,
  }
  if (state.phase === "idle") {
    state.interrupt = 0
  }
  return state
}

export function computeFooterHeight(input: {
  viewType: FooterView["type"]
  routeType: FooterPromptRoute["type"]
  terminalHeight: number
  base: number
  rows: number
  subagentMenuRows: number
  hasStartup: boolean
}): number {
  const panel = footerPanelLayout(input.terminalHeight)
  const prompt = footerPromptLayout(input.terminalHeight)
  const desired =
    input.viewType === "permission"
      ? input.base + PERMISSION_ROWS
      : input.viewType === "form"
        ? input.base + FORM_ROWS
        : ["command", "skill", "agent", "model", "variant", "settings"].includes(input.routeType)
          ? 1 + panel.frame + panel.limit
          : input.routeType === "queued-menu" || input.routeType === "subagent-menu"
            ? 1 + input.subagentMenuRows
            : input.routeType === "subagent"
              ? input.base + SUBAGENT_INSPECTOR_ROWS
              : prompt.padding * 2 + 1 + input.rows
  return Math.max(
    1,
    Math.min(
      desired + (input.hasStartup ? 1 : 0),
      input.terminalHeight - (input.viewType === "prompt" && input.routeType === "composer" ? 1 : 0),
    ),
  )
}

export function createFooterThemeController(deps: {
  renderer: CliRenderer
  initialTheme: RunTheme
  themeName: RunTuiConfig["theme"]
  theme: Accessor<RunTheme>
  setTheme: Setter<RunTheme>
  miniSettings: Accessor<MiniSettings>
  isGone: () => boolean
  enqueueFlush: (task: () => void | Promise<void>) => Promise<void>
  setScrollbackTheme: (theme: RunTheme) => void
}) {
  const themes: RunTheme[] = [deps.initialTheme]
  let paletteRefreshRunning = false
  let paletteRefreshQueued = false
  let themeRefreshTimeouts: NodeJS.Timeout[] = []

  const destroyTheme = (theme: RunTheme): void => {
    const index = themes.indexOf(theme)
    if (index === -1) {
      return
    }
    themes.splice(index, 1)
    theme.block.syntax?.destroy()
  }

  const applyTheme = (theme: RunTheme): void => {
    if (theme === deps.theme()) return
    themes.push(theme)
    deps.setTheme(theme)
    deps.renderer.setBackgroundColor(theme.background)
    deps.setScrollbackTheme(theme)
  }

  const handlePalette = (): Promise<void> | undefined => {
    if (deps.isGone() || paletteRefreshRunning) return
    const mono = deps.miniSettings().mono
    return resolveRunTheme(deps.renderer, deps.themeName, mono).then((theme) =>
      deps.enqueueFlush(() => {
        if (deps.isGone() || mono !== deps.miniSettings().mono) {
          theme.block.syntax?.destroy()
          return
        }
        applyTheme(theme)
      }),
    )
  }

  const handleThemeRefresh = (): Promise<void> | undefined => {
    if (deps.isGone()) {
      return
    }
    if (deps.miniSettings().mono) return handlePalette()

    if (paletteRefreshRunning) {
      paletteRefreshQueued = true
      return
    }

    paletteRefreshRunning = true
    const retry = deps.renderer.paletteDetectionStatus === "detecting"
    deps.renderer.clearPaletteCache()
    return deps.renderer
      .getPalette({ size: 256 })
      .catch(() => {})
      .then(() => {
        paletteRefreshRunning = false
        if (!retry && !paletteRefreshQueued) {
          // Theme files can change without a new terminal palette.
          return handlePalette()
        }

        paletteRefreshQueued = false
        return handleThemeRefresh()
      })
  }

  const handleThemeNotification = (sequence: string): boolean => {
    if (sequence !== "\x1b[?997;1n" && sequence !== "\x1b[?997;2n") {
      return false
    }

    // OpenTUI clears its palette cache only when dark/light mode changes.
    // Refresh for same-mode terminal theme swaps too.
    queueMicrotask(handleThemeRefresh)
    return false
  }

  const handleThemeSignal = (): void => {
    // Omarchy signals immediately after requesting a terminal config reload.
    for (const timeout of themeRefreshTimeouts) clearTimeout(timeout)
    themeRefreshTimeouts = THEME_REFRESH_DELAYS.map((delay) =>
      setTimeout(() => {
        handleThemeRefresh()
      }, delay),
    )
  }

  const dispose = (): void => {
    for (const timeout of themeRefreshTimeouts) clearTimeout(timeout)
    themeRefreshTimeouts.length = 0
    void deps.renderer.closed
      .catch(() => {})
      .then(() => {
        for (const theme of [...themes]) destroyTheme(theme)
      })
  }

  return {
    destroyTheme,
    applyTheme,
    handlePalette,
    handleThemeNotification,
    handleThemeRefresh,
    handleThemeSignal,
    dispose,
  }
}

export function createFooterTimers(deps: {
  isGone: () => boolean
  isClosed: () => boolean
  isRunning: () => boolean
  noticeDuration: number
  patch: (next: FooterPatch) => void
}) {
  let interruptTimeout: NodeJS.Timeout | undefined
  let exitTimeout: NodeJS.Timeout | undefined
  let noticeTimeout: NodeJS.Timeout | undefined

  const clearInterrupt = (): void => {
    if (!interruptTimeout) return
    clearTimeout(interruptTimeout)
    interruptTimeout = undefined
  }
  const clearExit = (): void => {
    if (!exitTimeout) return
    clearTimeout(exitTimeout)
    exitTimeout = undefined
  }
  const clearNotice = (): void => {
    if (!noticeTimeout) return
    clearTimeout(noticeTimeout)
    noticeTimeout = undefined
  }
  const armInterrupt = (): void => {
    clearInterrupt()
    interruptTimeout = setTimeout(() => {
      interruptTimeout = undefined
      if (deps.isGone() || !deps.isRunning()) return
      deps.patch({ interrupt: 0 })
    }, 5000)
  }
  const armExit = (): void => {
    clearExit()
    exitTimeout = setTimeout(() => {
      exitTimeout = undefined
      if (deps.isGone() || deps.isClosed()) return
      deps.patch({ exit: 0 })
    }, 5000)
  }
  const setNotice = (status: string): void => {
    clearNotice()
    deps.patch({ notice: status })
    if (!status) return
    noticeTimeout = setTimeout(() => {
      noticeTimeout = undefined
      deps.patch({ notice: "" })
    }, deps.noticeDuration)
  }
  const clearAll = (): void => {
    clearInterrupt()
    clearExit()
    clearNotice()
  }

  return { clearInterrupt, clearExit, clearNotice, armInterrupt, armExit, setNotice, clearAll }
}
