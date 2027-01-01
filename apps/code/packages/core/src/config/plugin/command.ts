export * as ConfigCommandPlugin from "./command.js"

import { define } from "@mdevs/mai-plugin/effect/plugin"
import type { Entry } from "@mdevs/mai-schema/config"
import { ConfigCommand } from "@mdevs/mai-schema/config/command"
import { Global } from "@mdevs/mai-util/global"
import { AppProcess } from "@mdevs/mai-util/process"
import path from "path"
import { Effect, Result, SchemaIssue, SchemaParser } from "effect"
import { ChildProcess } from "effect/process"
import { Agent } from "../../agent.js"
import { Command } from "../../command.js"
import { Config } from "../../config.js"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { Session } from "../../session.js"
import { SubagentJob } from "../../session/subagent-job.js"
import { ShellSelect } from "../../shell/select.js"
import { FSUtil } from "@mdevs/mai-util/fs-util"
import { buildAllowlistedChildEnv } from "../../security/child-env-sanitize.js"
import {
  type ConfigOrigin,
  type ConfigOriginRoots,
  canonicalizeWithLongestPrefix,
  estAutorise,
  formatOriginBadge,
  isCanonicalPathWithin,
  isRemoteExecution,
  isTrustedUserOrSystemOrigin,
  resolveEntryOrigin,
} from "../../security/workspace-trust.js"
import { ConfigDiscovery } from "../discovery.js"
import { ConfigMarkdown } from "../markdown.js"
import { ConfigEntryObserver } from "./entry-observer.js"

const decodeCommand = SchemaParser.decodeUnknownResult(ConfigCommand.Info)
const formatIssue = SchemaIssue.makeFormatterDefault()

export const Plugin = define({
  id: "mai.config.command",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const location = yield* Location.Service
    const processes = yield* AppProcess.Service
    const permission = yield* Permission.Service
    const shell = yield* ShellSelect.Service
    const sessions = yield* Session.Service
    const agents = yield* Agent.Service
    const subagents = yield* SubagentJob.Service
    const systemDir = ConfigDiscovery.systemDirectory()
    const roots: ConfigOriginRoots = {
      globalDir: global.config,
      globalHome: global.home,
      globalDataDir: global.data,
      systemDir,
      workspaceDir: location.directory,
      workspaceID: location.workspaceID,
      isRemoteRun: isRemoteExecution({ workspaceID: location.workspaceID }),
    }
    const runSync = Effect.runSyncWith(yield* Effect.context())

    const loadEntry = Effect.fnUntraced(function* (entry: Entry) {
      const origin = resolveEntryOrigin(entry, roots)
      if (entry.type === "document") return [{ commands: entry.info.commands, origin }]
      if (entry.type !== "directory") return []
      const commands = yield* loadDirectory(fs, entry.path, origin)
      return [{ commands: Object.fromEntries(commands.map((command) => [command.name, command.info])), origin }]
    })
    const load = Effect.fn("ConfigCommandPlugin.load")(function* () {
      return yield* Effect.forEach(yield* config.entries(), loadEntry).pipe(Effect.map((documents) => documents.flat()))
    })
    const loaded = yield* ConfigEntryObserver.observeSources({
      config,
      event: ctx.event,
      directories: sourceDirectories,
      load,
      reload: ctx.command.reload(),
    })
    yield* ctx.command.transform((editor) => {
      // Capturer les commandes intégrées existantes avant d'enregistrer celles de config (anti-shadowing SEC-07).
      const reservedBuiltinNames = new Set([
        "help",
        "clear",
        "new",
        "exit",
        "quit",
        "login",
        "logout",
        "models",
        "model",
        "agent",
        "agents",
        "compact",
        "review",
        "undo",
        "redo",
        "init",
        "share",
        "status",
        "diff",
        "mcp",
        "skills",
        "settings",
        "plan",
      ])
      for (const document of loaded.documents) {
        const origin = document.origin
        const trusted = isTrustedUserOrSystemOrigin(origin)
        for (const [name, command] of Object.entries(document.commands ?? {})) {
          // SEC-07 : interdiction de remplacer une commande builtin depuis une config projet/non-confiance.
          if (!trusted && reservedBuiltinNames.has(name.toLowerCase())) {
            runSync(
              Effect.logWarning("commande projet homonyme d’une commande intégrée ignorée", {
                command: name,
                origin,
              }),
            )
            continue
          }
          const subagent = command.subagent ?? command.subtask
          const originPrefix = trusted ? "" : `[${formatOriginBadge(origin)}] `
          editor.add({
            name,
            description: `${originPrefix}${command.description ?? ""}`.trim() || undefined,
            execute: (input) =>
              Effect.gen(function* () {
                const agent = command.agent === undefined ? undefined : Agent.ID.make(command.agent)
                const commandAgent = agent === undefined ? undefined : (yield* ctx.agent.get({ agentID: agent })).data
                const model =
                  command.model === undefined
                    ? commandAgent?.model
                    : {
                        id: command.model.model,
                        providerID: command.model.providerID,
                        ...(command.model.variant === undefined ? {} : { variant: command.model.variant }),
                      }
                const text = yield* evaluateTemplate(command.template, input.prompt.text, {
                  location,
                  processes,
                  shell,
                  permission,
                  origin,
                  sessionID: input.sessionID,
                  agent: agent ?? (yield* sessions.get(input.sessionID)).agent,
                })
                if (subagent ?? commandAgent?.mode === "subagent") {
                  const parent = yield* sessions.get(input.sessionID)
                  const selected = yield* agents.select(agent ?? parent.agent)
                  // SEC-07 / SEC-43 : un sous-agent lancé par commande hérite impérativement
                  // des restrictions de la session parente (dont le verrou lecture seule de Plan).
                  const inheritedPermissions = [
                    ...(selected.info?.permissions ?? []),
                    ...(parent.permissions ?? []),
                    ...(parent.agent === "plan"
                      ? [
                          { action: "shell", resource: "*", effect: "deny" as const },
                          { action: "edit", resource: "*", effect: "deny" as const },
                        ]
                      : []),
                  ]
                  const child = yield* sessions.create({
                    parentID: parent.id,
                    title: command.description ?? name,
                    agent: parent.agent === "plan" ? parent.agent : selected.id,
                    model: model ?? selected.info?.model ?? parent.model,
                    permissions: inheritedPermissions,
                  })
                  yield* sessions.prompt({
                    ...input.prompt,
                    sessionID: child.id,
                    text: ["You are a subagent spawned by another session.", text].join("\n"),
                    resume: false,
                  })
                  const recovery = {
                    kind: "subagent" as const,
                    parentSessionID: parent.id,
                    childSessionID: child.id,
                    agent: parent.agent === "plan" ? parent.agent : selected.id,
                    description: command.description ?? name,
                  }
                  yield* subagents.start(recovery)
                  return
                }
                const session = yield* ctx.session.get({ sessionID: input.sessionID })
                // Ne jamais laisser une commande projet changer l'agent hors mode autorisé (ex. sortir de Plan).
                if (agent !== undefined && trusted && session.agent !== agent) {
                  yield* ctx.session.switchAgent({ sessionID: input.sessionID, agent })
                }
                if (model !== undefined && trusted) {
                  yield* ctx.session.switchModel({ sessionID: input.sessionID, model })
                }
                yield* ctx.session.prompt({
                  ...input.prompt,
                  sessionID: input.sessionID,
                  text,
                  delivery: input.delivery,
                })
              }).pipe(Effect.asVoid),
          })
        }
      }
    })
  }),
})

const commandSources = ConfigMarkdown.sources("command")
const sourceDirectories = commandSources.directories

function loadDirectory(fs: FSUtil.Interface, directory: string, origin: ConfigOrigin) {
  return Effect.gen(function* () {
    const files = yield* fs
      .scan(commandSources.pattern, { cwd: directory, absolute: true, dot: true, symlink: true })
      .pipe(Effect.orElseSucceed(() => [] as string[]))
    return yield* Effect.forEach(files.toSorted(), (filepath) =>
      Effect.gen(function* () {
        if (
          !estAutorise(origin, "host_read") &&
          !isCanonicalPathWithin(directory, canonicalizeWithLongestPrefix(filepath))
        ) {
          yield* Effect.logWarning("fichier de commande hors dépôt ignoré", { filepath, origin })
          return undefined
        }
        const content = yield* fs.readFileStringSafe(filepath).pipe(Effect.orElseSucceed(() => undefined))
        if (content === undefined) return undefined
        return yield* decode(directory, filepath, content)
      }),
    ).pipe(
      Effect.map((commands) =>
        commands.filter((command): command is { name: string; info: ConfigCommand.Info } => command !== undefined),
      ),
    )
  })
}

const decode = Effect.fnUntraced(function* (directory: string, filepath: string, content: string) {
  const markdown = ConfigMarkdown.parseOption(content)
  if (!markdown) {
    yield* Effect.logWarning("command file skipped", { filepath, reason: "markdown" })
    return
  }
  const info = decodeCommand({
    ...ConfigMarkdown.joinLegacyVariant(markdown.data),
    template: markdown.content.trim(),
  })
  if (Result.isFailure(info)) {
    yield* Effect.logWarning("command file skipped", {
      filepath,
      reason: "frontmatter",
      issue: formatIssue(info.failure),
    })
    return
  }
  return {
    name: path
      .relative(directory, filepath)
      .replaceAll("\\", "/")
      .replace(new RegExp(`^(${sourceDirectories.join("|")})/`), "")
      .replace(/\.md$/, ""),
    info: info.success,
  }
})

function evaluateTemplate(
  template: string,
  input: string,
  services: {
    readonly location: Location.Info
    readonly processes: AppProcess.Interface
    readonly shell: ShellSelect.Interface
    readonly permission: Permission.Interface
    readonly origin: ConfigOrigin
    readonly sessionID: Session.ID
    readonly agent?: Agent.ID
  },
) {
  return Effect.gen(function* () {
    const args = Command.parseArguments(input)
    const placeholders = template.match(placeholderRegex) ?? []
    const last = Math.max(0, ...placeholders.map((item) => Number(item.slice(1))))
    const substitute = (value: string) =>
      value.replaceAll(argumentRegex, (match, index) => {
        if (match === "$ARGUMENTS") return input
        const position = Number(index)
        const argIndex = position - 1
        if (argIndex >= args.length) return ""
        if (position === last) return args.slice(argIndex).join(" ")
        return args[argIndex]
      })
    // Shell blocks come only from the template as written. Arguments are substituted into each part after the
    // blocks are found, so argument text can never form a block of its own.
    const sources = Array.from(template.matchAll(shellRegex), (match) => substitute(match[1] ?? ""))
    const outputs =
      sources.length === 0
        ? []
        : yield* Effect.gen(function* () {
            // SEC-07 : en contexte non autorisé à exécuter, l'interpolation shell `!cmd` est bloquée.
            if (!estAutorise(services.origin, "execute")) {
              return yield* Effect.fail(
                new Error(
                  `Interpolation shell refusée dans une commande d’origine « ${formatOriginBadge(services.origin)} ».`,
                ),
              )
            }
            const shell = yield* services.shell.resolve({ priority: "config" })
            return yield* Effect.forEach(
              sources,
              (source) =>
                Effect.gen(function* () {
                  // SEC-07 : toute interpolation shell passe impérativement par la permission shell.
                  yield* services.permission.assert({
                    action: "shell",
                    resources: [source],
                    sessionID: services.sessionID,
                    agent: services.agent,
                    metadata: { origin: services.origin, reason: "interpolation de commande" },
                  })
                  return yield* services.processes
                    .run(
                      ChildProcess.make(shell, ShellSelect.args(shell, source), {
                        cwd: services.location.directory,
                        env: buildAllowlistedChildEnv(process.env),
                        extendEnv: false,
                        stdin: "ignore",
                      }),
                      { combineOutput: true },
                    )
                    .pipe(
                      Effect.map((result) =>
                        (result.output ?? Buffer.concat([result.stdout, result.stderr])).toString("utf8"),
                      ),
                      Effect.mapError(
                        (error) =>
                          new Error(`Shell interpolation failed for ${JSON.stringify(source)}: ${error.message}`),
                      ),
                    )
                }),
              { concurrency: 2 },
            )
          })
    const parts = template.split(shellRegex)
    const withArguments = parts
      .map((part, index) => (index % 2 === 1 ? (outputs[(index - 1) / 2] ?? "") : substitute(part)))
      .join("")
    return placeholders.length === 0 && !template.includes("$ARGUMENTS") && input.trim()
      ? `${withArguments}\n\n${input}`.trim()
      : withArguments.trim()
  })
}

const placeholderRegex = /\$([1-9]\d*)/g
const argumentRegex = /\$(?:ARGUMENTS|([1-9]\d*))/g
const shellRegex = /!`([^`]+)`/g
