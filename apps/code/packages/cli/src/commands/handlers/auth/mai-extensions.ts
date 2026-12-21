/**
 * Socle partagé des commandes CLI pour gérer les catalogues mAI Web
 * (`lib/plugins` et `lib/mcp-templates`) via `@mdevs/mai-auth`.
 */

import { EOL } from "node:os"
import { password, text } from "@clack/prompts"
import {
  clearStoredMaiSession,
  fetchMaiMcpTemplates,
  fetchMaiPlugins,
  installMaiMcpTemplate,
  invalidateMaiSyncCache,
  uninstallMaiMcpTemplate,
  updateMaiMcpTemplate,
  updateMaiPlugin,
  type MaiApiResult,
  type MaiAuthClient,
  type MaiMcpServerSummary,
  type MaiMcpTemplateItem,
  type MaiMcpTemplatesSnapshot,
  type MaiPersonalPluginItem,
  type MaiPluginCatalogItem,
  type MaiPluginsSnapshot,
} from "@mdevs/mai-auth"
import { MaiCode } from "@mdevs/mai-client"
import { Service, type Endpoint } from "@mdevs/mai-client/effect/service"
import { Effect, Option, Redacted } from "effect"
import { Server } from "../../../commands/commands"
import { Env } from "../../../env"
import { ServiceConfig } from "../../../services/service-config"
import { prompt, requireInteractive } from "../../../ui/prompt"
import {
  createCliAuthClient,
  formatCliReloginMessage,
  formatTierLabel,
  resolveActiveCliSession,
  type ActiveCliSession,
} from "./mai-cli-client"

export type CliMaiSession = {
  readonly client: MaiAuthClient
  readonly session: ActiveCliSession
}

export function resolveOptionalMaiCliSession(): CliMaiSession | null {
  const session = resolveActiveCliSession()
  if (!session) return null
  return {
    client: createCliAuthClient(),
    session,
  }
}

export const requireMaiCliSession = Effect.fn("cli.mai-extensions.require-session")(function* () {
  const resolved = resolveOptionalMaiCliSession()
  if (!resolved) {
    return yield* Effect.fail(
      new Error("Aucune session mAI Web active. Exécutez d’abord « mai login » pour vous connecter."),
    )
  }
  return resolved
})

export function unwrapMaiApi<T>(result: MaiApiResult<T>, session: ActiveCliSession): Effect.Effect<T, Error> {
  if (result.ok) return Effect.succeed(result.data)
  if (result.requiresRelogin && session.source === "session") {
    clearStoredMaiSession()
  }
  return Effect.fail(new Error(formatCliReloginMessage(result.error, Boolean(result.requiresRelogin))))
}

export function looksLikeNpmOrLocalPluginSpec(spec: string): boolean {
  const trimmed = spec.trim()
  return (
    trimmed.startsWith("@") ||
    trimmed.startsWith(".") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("file:") ||
    trimmed.startsWith("git+") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.includes("/") ||
    trimmed.includes("\\")
  )
}

export function resolveMaiPluginCatalogMatch(
  snapshot: MaiPluginsSnapshot,
  query: string,
): MaiPluginCatalogItem | undefined {
  const trimmed = query.trim().toLowerCase()
  return (
    snapshot.catalog.find((item) => item.id.toLowerCase() === trimmed) ??
    snapshot.catalog.find((item) => item.name.toLowerCase() === trimmed)
  )
}

export function resolveMaiUserPluginMatch(
  snapshot: MaiPluginsSnapshot,
  query: string,
): MaiPersonalPluginItem | undefined {
  const trimmed = query.trim().toLowerCase()
  return (
    snapshot.personal.find((item) => item.id.toLowerCase() === trimmed) ??
    snapshot.personal.find((item) => item.slug?.toLowerCase() === trimmed) ??
    snapshot.personal.find((item) => item.name.toLowerCase() === trimmed)
  )
}

export function resolveMaiMcpTemplateMatch(
  snapshot: MaiMcpTemplatesSnapshot,
  query: string,
): MaiMcpTemplateItem | undefined {
  const trimmed = query.trim().toLowerCase()
  return (
    snapshot.templates.find((tpl) => tpl.id.toLowerCase() === trimmed) ??
    snapshot.templates.find((tpl) => tpl.name.toLowerCase() === trimmed)
  )
}

export function resolveMaiMcpServerMatch(
  snapshot: MaiMcpTemplatesSnapshot,
  query: string,
): MaiMcpServerSummary | undefined {
  const trimmed = query.trim().toLowerCase()
  return (
    snapshot.servers.find((srv) => srv.id === query.trim()) ??
    snapshot.servers.find((srv) => srv.templateId?.toLowerCase() === trimmed) ??
    snapshot.servers.find((srv) => srv.name.toLowerCase() === trimmed)
  )
}

export function isWebOnlyOauthPlugin(item: MaiPluginCatalogItem): boolean {
  const integration = item.integration
  if (!integration) return false
  return (
    integration.webOnlyAuth === true ||
    integration.authMode === "oauth" ||
    integration.authMode === "github_app"
  )
}

export function formatMaiPluginsTable(snapshot: MaiPluginsSnapshot): string {
  const catalogRows = snapshot.catalog.map((item) => {
    const status = item.installed ? (item.enabled ? "Activé ✓" : "Désactivé ○") : "Disponible"
    const countSuffix =
      item.integration && (item.integration.accountCount ?? 0) > 1
        ? ` (${item.integration.accountCount} comptes)`
        : ""
    const auth = item.integration
      ? item.integration.connected
        ? `Connecté${countSuffix} (${item.integration.accountLabel ?? item.integration.label})`
        : isWebOnlyOauthPlugin(item)
          ? "OAuth (Web uniquement → synchro)"
          : item.integration.fields.length > 0
            ? `Config. requise (${item.integration.fields.length} champs)`
            : "Jeton requis"
      : "Sans configuration"
    return [item.id, item.name, item.categoryLabel, status, auth]
  })
  const personalRows = snapshot.personal.map((item) => [
    item.slug ?? item.id,
    item.name,
    "Personnel",
    item.isEnabled ? "Activé ✓" : "Désactivé ○",
    item.kind === "oauth" ? "OAuth (Web uniquement → synchro)" : (item.kind ?? "-"),
  ])

  const all = [...catalogRows, ...personalRows]
  if (all.length === 0) return "Aucun plugin mAI Web disponible."
  const table = [["ID", "NOM", "CATÉGORIE", "STATUT", "INTÉGRATION"], ...all]
  const widths = [0, 1, 2, 3].map((col) => Math.max(...table.map((row) => row[col]!.length)))
  return table
    .map(
      (row) =>
        `${row[0]!.padEnd(widths[0]!)}  ${row[1]!.padEnd(widths[1]!)}  ${row[2]!.padEnd(widths[2]!)}  ${row[3]!.padEnd(widths[3]!)}  ${row[4]!}`,
    )
    .join(EOL)
}

export function formatMaiMcpTemplatesTable(
  templates: readonly MaiMcpTemplateItem[],
  servers: readonly MaiMcpServerSummary[],
): string {
  if (templates.length === 0) return "Aucun modèle MCP trouvé dans cette catégorie."
  const rows = templates.map((tpl) => {
    const srv = servers.find((s) => s.templateId === tpl.id || s.id === tpl.installedServerId)
    const status = !tpl.tierAllowed
      ? `Forfait ${formatTierLabel(tpl.minTier)}`
      : tpl.installed
        ? tpl.missingRequiredCredentials || srv?.missingRequiredCredentials
          ? "Config. requise !"
          : tpl.enabled
            ? "Activé ✓"
            : "Désactivé ○"
        : "Disponible"
    const authLabel =
      tpl.authType === "none"
        ? "Sans clé"
        : tpl.authType === "oauth2"
          ? "OAuth2"
          : tpl.authType === "api_key"
            ? "Clé API"
            : tpl.authType === "bearer"
              ? "Jeton Bearer"
              : "En-têtes HTTP"
    return [tpl.id, tpl.name, tpl.categoryLabel, authLabel, status, tpl.transport]
  })
  const table = [["ID", "NOM", "CATÉGORIE", "AUTH", "STATUT", "TRANSPORT"], ...rows]
  const widths = [0, 1, 2, 3, 4].map((col) => Math.max(...table.map((row) => row[col]!.length)))
  return table
    .map(
      (row) =>
        `${row[0]!.padEnd(widths[0]!)}  ${row[1]!.padEnd(widths[1]!)}  ${row[2]!.padEnd(widths[2]!)}  ${row[3]!.padEnd(widths[3]!)}  ${row[4]!.padEnd(widths[4]!)}  ${row[5]!}`,
    )
    .join(EOL)
}

export const promptCredentialField = Effect.fn("cli.mai-extensions.prompt-field")(function* (input: {
  readonly label: string
  readonly placeholder?: string
  readonly secret?: boolean
  readonly required?: boolean
}) {
  yield* requireInteractive(`Le champ obligatoire « ${input.label} » ne peut pas être saisi en mode non interactif.`)
  if (input.secret !== false) {
    return yield* prompt(() =>
      password({
        message: input.label,
        mask: "•",
        validate: (raw) => (input.required && !(raw ?? "").trim() ? "Champ requis." : undefined),
      }),
    ).pipe(Effect.map((v) => v.trim()))
  }
  return yield* prompt(() =>
    text({
      message: input.label,
      placeholder: input.placeholder,
      validate: (raw) => (input.required && !(raw ?? "").trim() ? "Champ requis." : undefined),
    }),
  ).pipe(Effect.map((v) => v.trim()))
})

const reloadRunningMaiServer = Effect.fn("cli.mai-extensions.reload-running-server")(function* () {
  const serverFlag = yield* Effect.serviceOption(Server).pipe(Effect.map(Option.flatten))
  const serverUrl = Option.getOrUndefined(serverFlag)
  let endpoint: Endpoint | undefined
  if (serverUrl !== undefined) {
    const password = yield* Env.password
    endpoint = {
      url: serverUrl,
      auth: password ? { type: "basic", username: "mai", password: Redacted.value(password) } : undefined,
    }
  } else if ((yield* ServiceConfig.read()).disabled !== true) {
    const options = yield* ServiceConfig.options({ checkVersion: false })
    endpoint = yield* Service.discover({ ...options, version: undefined })
  }
  if (!endpoint) return
  const client = MaiCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
  yield* Effect.tryPromise({
    try: () => client.location.reload({ signal: AbortSignal.timeout(2_500) }),
    catch: (cause) => cause,
  })
})

export function notifyRunningMaiServerReload() {
  return reloadRunningMaiServer().pipe(Effect.catchCause(() => Effect.void))
}

export const syncAfterMaiCliMutation = Effect.fn("cli.mai-extensions.sync-after-mutation")(function* (token?: string) {
  if (token?.trim()) {
    invalidateMaiSyncCache(token)
  }
  yield* notifyRunningMaiServerReload()
})

export const setMaiPluginEnabledCli = Effect.fn("cli.plugin.set-enabled")(function* (input: {
  readonly query: string
  readonly enabled: boolean
  readonly custom?: boolean
}) {
  const { session } = yield* requireMaiCliSession()
  const snap = yield* Effect.promise(() => fetchMaiPlugins(session.token)).pipe(
    Effect.flatMap((res) => unwrapMaiApi(res, session)),
  )

  const builtinMatch = input.custom ? undefined : resolveMaiPluginCatalogMatch(snap, input.query)
  if (builtinMatch) {
    if (!builtinMatch.installed) {
      return yield* Effect.fail(
        new Error(
          `Le plugin « ${builtinMatch.name} » n’est pas encore installé. Exécutez « mai plugin add ${builtinMatch.id} --mai ».`,
        ),
      )
    }
    yield* Effect.promise(() =>
      updateMaiPlugin(session.token, builtinMatch.id, { kind: "builtin", isEnabled: input.enabled }),
    ).pipe(Effect.flatMap((res) => unwrapMaiApi(res, session)))
    yield* syncAfterMaiCliMutation(session.token)
    process.stdout.write(`Plugin mAI Web « ${builtinMatch.name} » ${input.enabled ? "activé" : "désactivé"}.${EOL}`)
    return
  }

  const userMatch = resolveMaiUserPluginMatch(snap, input.query)
  if (!userMatch) {
    return yield* Effect.fail(new Error(`Plugin mAI Web introuvable : « ${input.query} »`))
  }
  yield* Effect.promise(() =>
    updateMaiPlugin(session.token, userMatch.id, { kind: "user", isEnabled: input.enabled }),
  ).pipe(Effect.flatMap((res) => unwrapMaiApi(res, session)))
  yield* syncAfterMaiCliMutation(session.token)
  process.stdout.write(`Plugin personnel « ${userMatch.name} » ${input.enabled ? "activé" : "désactivé"}.${EOL}`)
})

export const toggleOrRemoveMaiMcpCli = Effect.fn("cli.mcp.mutate-server")(function* (input: {
  readonly query: string
  readonly mode: "enable" | "disable" | "remove"
}) {
  const { session } = yield* requireMaiCliSession()
  const snap = yield* Effect.promise(() => fetchMaiMcpTemplates(session.token)).pipe(
    Effect.flatMap((res) => unwrapMaiApi(res, session)),
  )
  const server = resolveMaiMcpServerMatch(snap, input.query)
  if (!server) {
    return yield* Effect.fail(
      new Error(`Serveur MCP mAI Web introuvable : « ${input.query} ». Vérifiez « mai mcp templates ».`),
    )
  }

  if (input.mode === "remove") {
    yield* Effect.promise(() => uninstallMaiMcpTemplate(session.token, server.id)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    yield* syncAfterMaiCliMutation(session.token)
    process.stdout.write(`Serveur MCP mAI Web « ${server.name} » supprimé.${EOL}`)
    return
  }

  const isEnabled = input.mode === "enable"
  yield* Effect.promise(() => updateMaiMcpTemplate(session.token, server.id, { isEnabled })).pipe(
    Effect.flatMap((res) => unwrapMaiApi(res, session)),
  )
  yield* syncAfterMaiCliMutation(session.token)
  process.stdout.write(`Serveur MCP mAI Web « ${server.name} » ${isEnabled ? "activé" : "désactivé"}.${EOL}`)
})

export { fetchMaiMcpTemplates, fetchMaiPlugins, installMaiMcpTemplate, updateMaiPlugin }
