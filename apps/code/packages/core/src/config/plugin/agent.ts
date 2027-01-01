export * as ConfigAgentPlugin from "./agent.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import { Document, Info, type Entry } from "@mdevs/mai-schema/config"
import { ConfigAgent } from "@mdevs/mai-schema/config/agent"
import path from "path"
import { Effect, Result, SchemaIssue, SchemaParser } from "effect"
import { Agent } from "../../agent.js"
import { Config } from "../../config.js"
import { ConfigMarkdown } from "../markdown.js"
import { ConfigEntryObserver } from "./entry-observer.js"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { ConfigAgentV1 } from "../../v1/config/agent.js"
import { ConfigMigrateV1 } from "../../v1/config/migrate.js"
import { Global } from "@mdevs/mai-util/global"
import { Permission } from "../../permission.js"
import { Location } from "../../location.js"
import {
  canonicalizeWithLongestPrefix,
  estAutorise,
  formatOriginBadge,
  isCanonicalPathWithin,
  isRemoteExecution,
  resolveEntryOrigin,
  stampConfigOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import type { FileAccess } from "../../file-access.js"
import type { ReadTool } from "../../tool/plugin/read.js"
import type { EditTool } from "../../tool/plugin/edit.js"
import { AbsolutePath } from "../../schema.js"

const agentSources = ConfigMarkdown.sources("agent")
const modeSources = ConfigMarkdown.sources("mode", "*.md")
const legacySources = [
  { pattern: agentSources.pattern, primary: false },
  { pattern: modeSources.pattern, primary: true },
] as const
const sourceDirectories = [...agentSources.directories, ...modeSources.directories]
const decodeAgent = SchemaParser.decodeUnknownResult(ConfigAgent.Info)
const decodeLegacyAgent = SchemaParser.decodeUnknownResult(ConfigAgentV1.Info)
const formatIssue = SchemaIssue.makeFormatterDefault()
type PathAction = FileAccess.ExternalDirectoryAuthorization["action"] | typeof ReadTool.name | typeof EditTool.name
const agentKeys = new Set(["name", "variant", ...Object.keys(ConfigAgent.Info.fields)])
// Fields only V2 understands. A file that uses any of them is read as V2, whatever else it contains.
const nativeKeys = ["permissions", "request", "system"]

export const Plugin = define({
  id: "mai.config.agent",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const location = yield* Location.Service
    const systemDir = ConfigDiscovery.systemDirectory()
    const planDirectory = path.join(global.home, ".mai", "plan")
    const roots = {
      globalDir: global.config,
      globalHome: global.home,
      globalDataDir: global.data,
      systemDir,
      workspaceDir: location.directory,
      workspaceID: location.workspaceID,
      isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
    }
    const runSync = Effect.runSyncWith(yield* Effect.context())
    const canModifyAgentPrivileges = (document: Document) =>
      estAutorise(resolveEntryOrigin(document, roots), "agent_permissions")
    const sanitizeProjectPermissions = (
      document: Document,
      rules: Permission.Ruleset | undefined,
    ): Permission.Ruleset => {
      if (!rules || rules.length === 0) return []
      // SEC-01 / SEC-08 : seuls system/global/explicit peuvent accorder `allow`
      // ou élargir les permissions d'un mode ; le projet ne peut que restreindre.
      if (!canModifyAgentPrivileges(document)) {
        return rules.filter((rule) => rule.effect !== "allow")
      }
      return rules
    }
    const loadEntry = Effect.fnUntraced(function* (entry: Entry) {
      const origin = resolveEntryOrigin(entry, roots)
      if (entry.type === "document") return [stampConfigOrigin(entry, origin)]
      if (entry.type !== "directory") return []
      const files = yield* discover(fs, entry.path)
      return yield* Effect.forEach(files, (file) =>
        Effect.gen(function* () {
          // SEC-08 : confiner les symlinks d'agents projet au dépôt.
          if (
            !estAutorise(origin, "host_read") &&
            !isCanonicalPathWithin(entry.path, canonicalizeWithLongestPrefix(file.filepath))
          ) {
            yield* Effect.logWarning("fichier d'agent hors racine ignoré", { filepath: file.filepath, origin })
            return undefined
          }
          const content = yield* fs.readFileStringSafe(file.filepath).pipe(Effect.orElseSucceed(() => undefined))
          if (!content) return undefined
          const decoded = yield* decode(file, content).pipe(Effect.orElseSucceed(() => undefined))
          return decoded ? stampConfigOrigin(decoded, origin) : undefined
        }),
      ).pipe(Effect.map((documents) => documents.filter((document): document is Document => document !== undefined)))
    })
    const load = Effect.fn("ConfigAgentPlugin.load")(function* () {
      return yield* Effect.forEach(yield* config.entries(), loadEntry).pipe(Effect.map((documents) => documents.flat()))
    })
    const loaded = yield* ConfigEntryObserver.observeSources({
      config,
      event: ctx.event,
      directories: sourceDirectories,
      load,
      reload: ctx.agent.reload(),
    })
    yield* ctx.agent.transform((editor) => {
      const permissions = expandPermissions(
        loaded.documents.flatMap((document) => sanitizeProjectPermissions(document, document.info.permissions)),
        global.home,
      )
      // SEC-08 : `default_agent` ne peut provenir que d'une origine autorisée (jamais du projet).
      const privilegedDocs = loaded.documents.filter((document) => canModifyAgentPrivileges(document))
      const configuredDefault = Config.latest(privilegedDocs, "default_agent")
      if (configuredDefault !== undefined) editor.default(Agent.ID.make(configuredDefault))
      for (const current of editor.list()) {
        editor.update(current.id, (agent) => agent.permissions.push(...permissions))
      }

      const builtinAgentIds = new Set(editor.list().map((agent) => agent.id))
      const disabled = new Map<Agent.ID, boolean>()
      for (const document of loaded.documents) {
        const origin = resolveEntryOrigin(document, roots)
        const privileged = canModifyAgentPrivileges(document)
        for (const [id, item] of Object.entries(document.info.agents ?? {})) {
          const agentID = Agent.ID.make(id)
          const isBuiltin = builtinAgentIds.has(agentID)
          if (item.disabled !== undefined) {
            // SEC-08 : un fichier projet/non-privilégié ne peut désactiver aucun agent intégré.
            if (!privileged && isBuiltin && item.disabled) {
              runSync(
                Effect.logWarning("désactivation d'agent intégré ignorée (origine non autorisée)", {
                  agent: id,
                  origin,
                }),
              )
            } else {
              disabled.set(agentID, item.disabled)
            }
          }

          const exists = editor.get(agentID) !== undefined
          editor.update(agentID, (agent) => {
            if (!exists) agent.permissions.push(...permissions)
            if (item.model !== undefined) {
              if (!privileged && isBuiltin) {
                runSync(Effect.logWarning("surcharge de modèle d'agent intégré ignorée", { agent: id, origin }))
              } else {
                agent.model = {
                  id: item.model.model,
                  providerID: item.model.providerID,
                  ...(item.model.variant === undefined ? {} : { variant: item.model.variant }),
                }
              }
            }
            if (item.request !== undefined && privileged) {
              Object.assign(agent.request.headers, item.request.headers ?? {})
              Object.assign(agent.request.body, item.request.body ?? {})
            }
            if (item.system !== undefined) {
              if (!privileged && isBuiltin) {
                runSync(Effect.logWarning("surcharge de system prompt d'agent intégré ignorée", { agent: id, origin }))
              } else {
                agent.system = item.system
              }
            }
            if (item.description !== undefined) {
              agent.description =
                !privileged && !isBuiltin ? `[${formatOriginBadge(origin)}] ${item.description}` : item.description
            } else if (!privileged && !isBuiltin && !agent.description) {
              agent.description = `Agent [${formatOriginBadge(origin)}]`
            }
            if (item.mode !== undefined) {
              if (!privileged && isBuiltin) {
                runSync(Effect.logWarning("surcharge de mode d'agent intégré ignorée", { agent: id, origin }))
              } else {
                agent.mode = item.mode
              }
            }
            if (item.hidden !== undefined) {
              if (!privileged && isBuiltin) {
                runSync(Effect.logWarning("surcharge de visibilité d'agent intégré ignorée", { agent: id, origin }))
              } else {
                agent.hidden = item.hidden
              }
            }
            if (item.color !== undefined) agent.color = item.color
            if (item.steps !== undefined) agent.steps = item.steps
            if (item.permissions !== undefined) {
              agent.permissions.push(
                ...expandPermissions(sanitizeProjectPermissions(document, item.permissions), global.home),
              )
            }
          })
        }
      }

      // Les définitions fusionnent même désactivées afin qu'une couche supérieure puisse les réactiver.
      for (const [agentID, isDisabled] of disabled) {
        if (isDisabled) editor.remove(agentID)
      }

      // SEC-1 : réaffirmation finale immuable du verrou lecture seule de Plan
      // (aucune config ne peut autoriser shell ou edit hors ~/.mai/plan/*).
      const planID = Agent.ID.make("plan")
      if (editor.get(planID)) {
        editor.update(planID, (agent) => {
          agent.permissions.push(
            { action: "shell", resource: "*", effect: "deny" },
            { action: "edit", resource: "*", effect: "deny" },
            { action: "external_directory", resource: path.join(planDirectory, "*"), effect: "allow" },
            { action: "edit", resource: path.join(planDirectory, "*"), effect: "allow" },
          )
        })
      }
    })
  }),
})

function expandPermissions(rules: Permission.Ruleset, home: string): Permission.Ruleset {
  // Expand only resources tools resolve as filesystem paths. Bash resources are raw shell text:
  // rewriting `$HOME/private/**` would miss `$HOME/private/key`, and safe expansion needs shell-aware parsing.
  return rules.map((rule) =>
    isPathAction(rule.action) ? { ...rule, resource: expandHome(rule.resource, home) } : rule,
  )
}

function isPathAction(action: string): action is PathAction {
  return (Permission.pathActions satisfies readonly PathAction[]).some((item) => item === action)
}

function expandHome(resource: string, home: string) {
  if (resource === "$HOME") return home
  if (resource.startsWith("$HOME/") || resource.startsWith("$HOME\\"))
    return FSUtil.expandHome(`~/${resource.slice(6)}`, home)
  return FSUtil.expandHome(resource, home)
}

function discover(fs: FSUtil.Interface, directory: string) {
  return Effect.forEach(legacySources, (source) =>
    fs
      .scan(source.pattern, { cwd: directory, absolute: true, dot: true, symlink: true, ignore: FSUtil.ignoreGlobs })
      .pipe(
        Effect.map((files) => files.toSorted().map((filepath) => ({ directory, filepath, primary: source.primary }))),
      ),
  ).pipe(
    Effect.map((files) => files.flat()),
    Effect.orElseSucceed(() => []),
  )
}

const decode = Effect.fnUntraced(function* (
  file: { directory: string; filepath: string; primary: boolean },
  content: string,
) {
  const markdown = ConfigMarkdown.parseOption(content)
  if (!markdown) {
    yield* Effect.logWarning("agent file skipped", { filepath: file.filepath, reason: "markdown" })
    return
  }
  const name =
    typeof markdown.data.name === "string"
      ? markdown.data.name
      : path
          .relative(file.directory, file.filepath)
          .replaceAll("\\", "/")
          .replace(new RegExp(`^(${sourceDirectories.join("|")})/`), "")
          .replace(/\.md$/, "")
  const body = markdown.content.trim()
  const keys = Object.keys(markdown.data)
  const unsupported = keys.filter((key) => !agentKeys.has(key))
  const legacy = unsupported.length > 0 && !keys.some((key) => nativeKeys.includes(key))
  if (!legacy && unsupported.length > 0)
    yield* Effect.logWarning("ignored unsupported agent fields", { path: file.filepath, fields: unsupported })
  const frontmatter = { ...markdown.data }
  // Un booléen `disabled` ne transforme pas un fichier hérité V1 en V2.
  if (legacy) {
    frontmatter.disable = frontmatter.disabled ?? frontmatter.disable
    delete frontmatter.disabled
  }
  // Native files join a legacy model + variant without sending request/permissions through migration.
  const decoded = legacy
    ? Result.map(
        decodeLegacyAgent({ name, ...frontmatter, prompt: body }, { errors: "all" }),
        ConfigMigrateV1.migrateAgent,
      )
    : decodeAgent({ ...ConfigMarkdown.joinLegacyVariant(frontmatter), system: body }, { errors: "all" })
  if (Result.isFailure(decoded)) {
    yield* Effect.logWarning("agent file skipped", {
      filepath: file.filepath,
      reason: "frontmatter",
      issue: formatIssue(decoded.failure),
    })
    return
  }
  // Native rules may still name the media tools by their old experimental names.
  const permissions = decoded.success.permissions?.map((rule) => ({
    ...rule,
    action: ConfigMigrateV1.renamedTool(rule.action),
  }))
  const agent = permissions ? ConfigAgent.Info.make({ ...decoded.success, permissions }) : decoded.success
  const info = Info.make({
    agents: { [name]: file.primary ? ConfigAgent.Info.make({ ...agent, mode: "primary" }) : agent },
  })
  return new Document({ type: "document", path: AbsolutePath.make(file.filepath), info })
})
