export * as MaiSyncPlugin from "./mai-sync.js"

import {
  consumeMaiSyncRefreshRequest,
  fetchMaiSync,
  getMaiCodeApiBase,
  isMaiSyncExplicitlyDisabled,
  readCachedSyncBundle,
  resolveActiveMaiToken,
  resolveMaiSyncEndpoint,
  type MaiSyncBundle,
} from "@mdevs/mai-auth"
import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Mcp } from "@mdevs/mai-schema/mcp"
import { AbsolutePath } from "@mdevs/mai-schema/schema"
import { Skill } from "@mdevs/mai-schema/skill"
import { Effect } from "effect"

/**
 * Synchronise automatiquement dans mAI Code les plugins, serveurs MCP et skills
 * configurés sur mAI Web lorsque l'utilisateur est authentifié (`/login`).
 *
 * Aucun secret brut n'est rapatrié localement :
 * - chaque plugin activé dispose de sa propre entrée MCP `/api/code/mcp/plugin-<id>`
 *   (avec repli sur `/api/code/mcp/plugins` si un serveur distant plus ancien ne l'expose pas) ;
 * - chaque serveur MCP Web passe par `/api/code/mcp/server-<id>` ;
 * - les skills sont injectés en mémoire sous `skill://mai-web/<id>/SKILL.md`.
 */
export const Plugin = define({
  id: "mai.sync",
  effect: Effect.fn("MaiSyncPlugin")(function* (ctx) {
    const bootToken = resolveActiveMaiToken()
    let syncedBundle: MaiSyncBundle | undefined
    let syncedForToken = ""

    if (bootToken && !isMaiSyncExplicitlyDisabled(process.env)) {
      const apiBase = getMaiCodeApiBase()
      const refresh = consumeMaiSyncRefreshRequest()
      const res = yield* Effect.promise(() =>
        fetchMaiSync(bootToken, { apiBase, cache: true, env: process.env, refresh }),
      )
      if (res.ok) {
        syncedBundle = res.bundle
        syncedForToken = bootToken
      }
    }

    const resolveSyncState = () => {
      const currentToken = resolveActiveMaiToken()
      if (!currentToken || isMaiSyncExplicitlyDisabled(process.env)) return undefined
      const apiBase = getMaiCodeApiBase()
      const cached = readCachedSyncBundle(currentToken, { apiBase })
      if (cached) {
        syncedBundle = cached
        syncedForToken = currentToken
      }
      if (!syncedBundle || currentToken !== syncedForToken) return undefined
      return { apiBase, bundle: syncedBundle, token: syncedForToken }
    }

    yield* ctx.mcp.transform((editor) => {
      const active = resolveSyncState()
      if (!active) return

      const { apiBase, bundle, token } = active
      const headers = { Authorization: `Bearer ${token}` }

      for (const plugin of bundle.plugins) {
        const endpointPath =
          plugin.endpointPath ??
          (plugin.mcpTarget && plugin.mcpTarget !== "plugins"
            ? `/api/code/mcp/${encodeURIComponent(plugin.mcpTarget)}`
            : bundle.endpoints.pluginsMcpPath)
        if (!endpointPath) continue

        let resolvedUrl: string
        try {
          resolvedUrl = resolveMaiSyncEndpoint(endpointPath, apiBase)
          if (new URL(resolvedUrl).origin !== new URL(apiBase).origin) continue
        } catch {
          continue
        }
        const baseName = plugin.slug?.trim() || plugin.id
        const candidateName = editor.get(baseName) ? `${baseName}-${plugin.id.slice(0, 6)}` : baseName
        if (editor.get(candidateName)) continue
        editor.set(
          candidateName,
          Mcp.RemoteConfig.make({
            type: "remote",
            url: resolvedUrl,
            headers,
            oauth: false,
            protocol: "legacy",
          }),
        )
      }

      for (const server of bundle.mcpServers) {
        let resolvedUrl: string
        try {
          resolvedUrl = resolveMaiSyncEndpoint(server.endpointPath, apiBase)
          if (new URL(resolvedUrl).origin !== new URL(apiBase).origin) continue
        } catch {
          continue
        }
        const candidateName = editor.get(server.slug) ? `${server.slug}-${server.id.slice(0, 6)}` : server.slug
        if (editor.get(candidateName)) continue
        editor.set(
          candidateName,
          Mcp.RemoteConfig.make({
            type: "remote",
            url: resolvedUrl,
            headers,
            oauth: false,
            protocol: "legacy",
          }),
        )
      }
    })

    yield* ctx.skill.transform((editor) => {
      const active = resolveSyncState()
      if (!active) return

      for (const skill of active.bundle.skills) {
        if (editor.get(skill.slug)) continue
        editor.add(
          Skill.Info.make({
            id: Skill.ID.make(skill.slug),
            name: Skill.Name.make(skill.slug),
            description: skill.description,
            path: AbsolutePath.make(`skill://mai-web/${skill.id}/SKILL.md`),
            content: skill.markdown,
          }),
        )
      }
    })
  }),
})
