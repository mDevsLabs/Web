export * as MaiSyncPlugin from "./mai-sync.js"

import {
  fetchMaiSync,
  getMaiCodeApiBase,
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
 * - les plugins Web passent par la passerelle MCP `/api/code/mcp/plugins` ;
 * - chaque serveur MCP Web passe par `/api/code/mcp/server-<id>` ;
 * - les skills sont injectés en mémoire sous `skill://mai-web/<id>/SKILL.md`.
 */
export const Plugin = define({
  id: "mai.sync",
  effect: Effect.fn("MaiSyncPlugin")(function* (ctx) {
    const bootToken = resolveActiveMaiToken()
    let syncedBundle: MaiSyncBundle | undefined
    let syncedForToken = ""

    if (bootToken) {
      const apiBase = getMaiCodeApiBase()
      const res = yield* Effect.promise(() => fetchMaiSync(bootToken, { apiBase }))
      if (res.ok) {
        syncedBundle = res.bundle
        syncedForToken = bootToken
      }
    }

    yield* ctx.mcp.transform((editor) => {
      const currentToken = resolveActiveMaiToken()
      if (!syncedBundle || !currentToken || currentToken !== syncedForToken) return

      const apiBase = getMaiCodeApiBase()
      const headers = { Authorization: `Bearer ${syncedForToken}` }

      if (syncedBundle.endpoints.pluginsMcpPath && syncedBundle.plugins.length > 0) {
        const pluginsServerName = editor.get("mai_plugins") ? "mai_web_plugins" : "mai_plugins"
        if (!editor.get(pluginsServerName)) {
          editor.set(
            pluginsServerName,
            Mcp.RemoteConfig.make({
              type: "remote",
              url: resolveMaiSyncEndpoint(syncedBundle.endpoints.pluginsMcpPath, apiBase),
              headers,
              oauth: false,
              protocol: "legacy",
            }),
          )
        }
      }

      for (const server of syncedBundle.mcpServers) {
        const candidateName = editor.get(server.slug)
          ? `${server.slug}-${server.id.slice(0, 6)}`
          : server.slug
        if (editor.get(candidateName)) continue
        editor.set(
          candidateName,
          Mcp.RemoteConfig.make({
            type: "remote",
            url: resolveMaiSyncEndpoint(server.endpointPath, apiBase),
            headers,
            oauth: false,
            protocol: "legacy",
          }),
        )
      }
    })

    yield* ctx.skill.transform((editor) => {
      const currentToken = resolveActiveMaiToken()
      if (!syncedBundle || !currentToken || currentToken !== syncedForToken) return

      for (const skill of syncedBundle.skills) {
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
