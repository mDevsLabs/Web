import type { ConflictViewMode } from "@mdevs/mai-ui/conflict-diff-card"
import type { SavedCommandItem } from "@mdevs/mai-ui/saved-command-bar"
import type {
  DevToolsCommandsListOutput,
  DevToolsCommandsRunOutput,
  DevToolsUpstreamStatusOutput,
} from "@mdevs/mai-client/promise"
import { createEffect, createMemo, createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { showToast } from "@/shell/notifications/toast"
import { useLayout } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"

type UpstreamStatus = DevToolsUpstreamStatusOutput
type CommandRunResult = DevToolsCommandsRunOutput
type SavedCommandDTO = DevToolsCommandsListOutput[number]

export type ConflictedFile = UpstreamStatus["conflicts"][number]

export function createDevWorkspaceController() {
  const global = useGlobal()
  const servers = useServers()
  const layout = useLayout()
  const tabs = useTabs()
  const language = useLanguage()

  const [state, set] = createStore<{
    directory: string
    remoteName: string
    remoteUrl: string
    branch: string
    selectedFile: string
    viewMode: ConflictViewMode
    loading: boolean
    pulling: boolean
    resolving: boolean
    runningCommand: boolean
    addOpen: boolean
    newLabel: string
    newCommand: string
    status?: UpstreamStatus
    syncSummary: string
    prompt: string
    commands: SavedCommandDTO[]
    lastRun?: CommandRunResult
    error?: string
  }>({
    directory: "",
    remoteName: "upstream",
    remoteUrl: "https://github.com/anomalyco/opencode",
    branch: "dev",
    selectedFile: "",
    viewMode: "split",
    loading: false,
    pulling: false,
    resolving: false,
    runningCommand: false,
    addOpen: false,
    newLabel: "",
    newCommand: "",
    syncSummary: "",
    prompt: "",
    commands: [],
  })

  const [editedContent, setEditedContent] = createSignal("")

  const targetContext = createMemo(() => {
    const preferred = layout.home.selection().server ?? tabs.lastTarget()?.server
    const list = servers.visible
    const ordered = preferred
      ? [
          ...list.filter((c) => ServerConnection.key(c) === preferred),
          ...list.filter((c) => ServerConnection.key(c) !== preferred),
        ]
      : list
    for (const conn of ordered) {
      const server = ServerConnection.key(conn)
      const ctx = global.serverCtx(server)
      if (!ctx || ctx.sdk.connection.status() !== "connected") continue
      const dirs = [
        ...new Set(
          [
            layout.home.selection().server === server ? layout.home.selection().directory : undefined,
            tabs.lastTarget()?.server === server ? tabs.lastTarget()?.directory : undefined,
            ...ctx.projects.used().map((project) => project.worktree),
            ctx.sync.data.path.home,
          ].filter((item): item is string => Boolean(item)),
        ),
      ]
      return { server, ctx, directories: dirs }
    }
    return undefined
  })

  const activeDirectory = createMemo(() => state.directory || targetContext()?.directories[0] || "")

  createEffect(() => {
    const target = targetContext()
    if (!target) return
    if (!state.directory && target.directories[0]) {
      set("directory", target.directories[0])
    }
  })

  const selectedConflict = createMemo<ConflictedFile | undefined>(() => {
    const list = state.status?.conflicts ?? []
    return list.find((item) => item.path === state.selectedFile) ?? list[0]
  })

  createEffect(() => {
    const conflict = selectedConflict()
    if (conflict) {
      set("selectedFile", conflict.path)
      setEditedContent(conflict.merged)
    }
  })

  const refresh = async () => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    set("loading", true)
    set("error", undefined)
    try {
      const [status, commands, promptRes] = await Promise.all([
        target.ctx.sdk.api.devTools.upstream.status({
          location: { directory },
          remote: state.remoteName,
          branch: state.branch,
        }),
        target.ctx.sdk.api.devTools.commands.list({ location: { directory } }),
        target.ctx.sdk.api.devTools.upstream.prompt({
          location: { directory },
          remote: state.remoteName,
          branch: state.branch,
        }),
      ])
      set("status", status)
      set("commands", [...commands])
      set("prompt", promptRes.prompt)
      if (status.upstreamRepo && !state.remoteUrl) {
        set("remoteUrl", status.upstreamRepo)
      }
    } catch (error) {
      set("error", formatServerError(error, language.t))
    } finally {
      set("loading", false)
    }
  }

  createEffect(() => {
    const target = targetContext()
    const directory = activeDirectory()
    if (target && directory) {
      void refresh()
    }
  })

  const syncUpstream = async (dryRun: boolean) => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    set("pulling", true)
    set("error", undefined)
    try {
      const res = await target.ctx.sdk.api.devTools.upstream.pull({
        location: { directory },
        remoteName: state.remoteName,
        remoteUrl: state.remoteUrl,
        branch: state.branch,
        dryRun,
      })
      set("status", res.state)
      set("syncSummary", res.summary)
      set("prompt", res.prompt)
      showToast({
        variant: res.status === "conflicted" ? "default" : "success",
        title: dryRun ? "Prévisualisation upstream" : "Synchronisation upstream",
        description: res.summary,
      })
    } catch (error) {
      const message = formatServerError(error, language.t)
      set("error", message)
      showToast({ variant: "error", title: "Erreur pull upstream", description: message })
    } finally {
      set("pulling", false)
    }
  }

  const resolveFile = async (filePath: string, strategy: "ours" | "theirs" | "custom", customContent?: string) => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    set("resolving", true)
    try {
      const nextStatus = await target.ctx.sdk.api.devTools.upstream.resolve({
        location: { directory },
        filePath,
        strategy,
        content: customContent,
        stage: true,
        remote: state.remoteName,
        branch: state.branch,
      })
      const promptRes = await target.ctx.sdk.api.devTools.upstream.prompt({
        location: { directory },
        remote: state.remoteName,
        branch: state.branch,
      })
      set("status", nextStatus)
      set("prompt", promptRes.prompt)
      showToast({ variant: "success", title: "Conflit résolu", description: `${filePath} a été indexé dans Git.` })
    } catch (error) {
      showToast({
        variant: "error",
        title: "Impossible de résoudre le conflit",
        description: formatServerError(error, language.t),
      })
    } finally {
      set("resolving", false)
    }
  }

  const abortMerge = async () => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    set("resolving", true)
    try {
      const nextStatus = await target.ctx.sdk.api.devTools.upstream.abort({
        location: { directory },
        remote: state.remoteName,
        branch: state.branch,
      })
      set("status", nextStatus)
      set("syncSummary", "Fusion upstream annulée.")
      set("prompt", "")
      showToast({ variant: "success", title: "Fusion annulée", description: "git merge --abort effectué." })
    } catch (error) {
      showToast({
        variant: "error",
        title: "Impossible d’annuler la fusion",
        description: formatServerError(error, language.t),
      })
    } finally {
      set("resolving", false)
    }
  }

  const copyPrompt = async (overrideText?: string) => {
    const text = overrideText ?? state.prompt
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      showToast({ variant: "success", title: "Prompt copié", description: "Prêt à coller ou lancer dans mAI Code." })
    } catch {
      showToast({ variant: "error", title: "Copie impossible", description: "Accès au presse-papiers refusé." })
    }
  }

  const launchAgentWithPrompt = (overridePrompt?: string) => {
    const target = targetContext()
    const directory = activeDirectory()
    const prompt = (overridePrompt ?? state.prompt).trim()
    if (!target || !directory || !prompt) return
    void tabs.newDraft({ server: target.server, directory, worktree: directory }, prompt)
  }

  const buildFilePrompt = (file: ConflictedFile) => {
    const s = state.status
    const header = [
      `Résous uniquement le conflit Git du fichier \`${file.path}\` (synchronisation ${s?.upstreamRepo ?? "upstream"} → mAI Code).`,
      `Dépôt : \`${s?.repoDir ?? activeDirectory()}\` · Branche : \`${s?.branch ?? "HEAD"}\` · Cible : \`${state.remoteName}/${state.branch}\`.`,
      "Invariants obligatoires mAI Code : français uniquement (`fr`), zéro fournisseur tiers, zéro UI mobile dans `apps/code/packages/*`, conserver `@mdevs/mai-*` et `mAI Code`.",
      "",
      "```diff",
      `--- ${file.path} (mAI Code / ours)`,
      `+++ ${file.path} (Upstream / theirs)`,
      ...file.hunks
        .slice(0, 4)
        .flatMap((h) => [
          `@@ Bloc #${h.index} (lignes ${h.startLine}-${h.endLine}) @@`,
          ...h.ours.split("\n").map((l: string) => `- ${l}`),
          ...h.theirs.split("\n").map((l: string) => `+ ${l}`),
        ]),
      "```",
    ]
    return header.join("\n")
  }

  const commandItems = createMemo<SavedCommandItem[]>(() =>
    state.commands.map((cmd) => ({
      id: cmd.id,
      label: cmd.label,
      command: cmd.command,
      cwd: cmd.cwd,
      pinned: cmd.pinned,
      running: state.runningCommand && state.lastRun?.id === cmd.id,
    })),
  )

  const runSavedCommand = async (item: SavedCommandItem) => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    set("runningCommand", true)
    try {
      const result = await target.ctx.sdk.api.devTools.commands.run({
        location: { directory },
        id: item.id,
        command: item.command,
        cwd: item.cwd,
      })
      set("lastRun", result)
      showToast({
        variant: result.exitCode === 0 ? "success" : "error",
        title: result.exitCode === 0 ? `${item.label} réussie` : `${item.label} en échec (${result.exitCode})`,
        description: `Durée : ${result.durationMs} ms`,
      })
    } catch (error) {
      showToast({
        variant: "error",
        title: "Échec d’exécution",
        description: formatServerError(error, language.t),
      })
    } finally {
      set("runningCommand", false)
    }
  }

  const togglePinCommand = async (item: SavedCommandItem) => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    const list = await target.ctx.sdk.api.devTools.commands.upsert({
      location: { directory },
      id: item.id,
      label: item.label,
      command: item.command,
      cwd: item.cwd,
      pinned: !item.pinned,
    })
    set("commands", [...list])
  }

  const removeSavedCommand = async (item: SavedCommandItem) => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory) return
    const list = await target.ctx.sdk.api.devTools.commands.remove({
      location: { directory },
      id: item.id,
    })
    set("commands", [...list])
  }

  const addSavedCommand = async () => {
    const target = targetContext()
    const directory = activeDirectory()
    if (!target || !directory || !state.newLabel.trim() || !state.newCommand.trim()) return
    const list = await target.ctx.sdk.api.devTools.commands.upsert({
      location: { directory },
      label: state.newLabel.trim(),
      command: state.newCommand.trim(),
      pinned: true,
    })
    set("commands", [...list])
    set("newLabel", "")
    set("newCommand", "")
    set("addOpen", false)
  }

  return {
    state,
    set,
    targetContext,
    activeDirectory,
    selectedConflict,
    editedContent,
    setEditedContent,
    commandItems,
    refresh,
    syncUpstream,
    resolveFile,
    abortMerge,
    copyPrompt,
    launchAgentWithPrompt,
    buildFilePrompt,
    runSavedCommand,
    togglePinCommand,
    removeSavedCommand,
    addSavedCommand,
  }
}
