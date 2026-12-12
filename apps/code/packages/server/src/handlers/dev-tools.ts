import path from "node:path"
import {
  abortUpstreamMerge,
  executeSavedCommand,
  getDevUpstreamStatus,
  pullUpstream,
  readSavedCommands,
  removeSavedCommand,
  resolveUpstreamConflict,
  upsertSavedCommand,
} from "@mdevs/mai-core/dev/dev-mode"
import { buildUpstreamConflictPrompt } from "@mdevs/mai-core/dev/upstream-conflicts"
import { Location } from "@mdevs/mai-core/location"
import { InvalidRequestError, ServiceUnavailableError, UnknownError } from "@mdevs/mai-protocol/errors"
import { Global } from "@mdevs/mai-util/global"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

function toServiceError(error: unknown): ServiceUnavailableError {
  return new ServiceUnavailableError({
    service: "devTools",
    message: error instanceof Error ? error.message : String(error),
  })
}

export const DevToolsHandler = HttpApiBuilder.group(Api, "server.devTools", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const storeFile = path.join(global.data, "dev-commands.json")

    return handlers
      .handle("devTools.upstream.status", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          return yield* Effect.tryPromise({
            try: () =>
              getDevUpstreamStatus(directory, {
                remote: ctx.query.remote,
                branch: ctx.query.branch,
              }),
            catch: toServiceError,
          })
        }),
      )
      .handle("devTools.upstream.pull", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          return yield* Effect.tryPromise({
            try: async () => {
              const savedCommands = await readSavedCommands(storeFile, directory)
              return pullUpstream(directory, {
                remoteName: ctx.payload.remoteName,
                remoteUrl: ctx.payload.remoteUrl,
                branch: ctx.payload.branch,
                dryRun: ctx.payload.dryRun,
                savedCommands,
              })
            },
            catch: toServiceError,
          })
        }),
      )
      .handle("devTools.upstream.resolve", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          return yield* Effect.tryPromise({
            try: () =>
              resolveUpstreamConflict(directory, {
                filePath: ctx.payload.filePath,
                strategy: ctx.payload.strategy,
                content: ctx.payload.content,
                stage: ctx.payload.stage,
                remote: ctx.payload.remote,
                branch: ctx.payload.branch,
              }),
            catch: toServiceError,
          })
        }),
      )
      .handle("devTools.upstream.abort", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          return yield* Effect.tryPromise({
            try: () =>
              abortUpstreamMerge(directory, {
                remote: ctx.payload.remote,
                branch: ctx.payload.branch,
              }),
            catch: toServiceError,
          })
        }),
      )
      .handle("devTools.upstream.prompt", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          return yield* Effect.tryPromise({
            try: async () => {
              const [state, savedCommands] = await Promise.all([
                getDevUpstreamStatus(directory, {
                  remote: ctx.payload.remote,
                  branch: ctx.payload.branch,
                }),
                readSavedCommands(storeFile, directory),
              ])
              const prompt = buildUpstreamConflictPrompt({
                repoDir: state.repoDir,
                branch: state.branch,
                upstreamRepo: state.upstreamRepo,
                targetRef: `${state.upstreamRemote}/${state.upstreamBranch}`,
                upstreamTag: state.upstreamTag,
                conflicts: state.conflicts,
                savedCommands,
              })
              const hunksCount = state.conflicts.reduce((sum, file) => sum + file.hunks.length, 0)
              return {
                prompt,
                filesCount: state.conflicts.length,
                hunksCount,
              }
            },
            catch: toServiceError,
          })
        }),
      )
      .handle("devTools.commands.list", () =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          return yield* Effect.tryPromise({
            try: () => readSavedCommands(storeFile, location.project.directory),
            catch: (error) => new UnknownError({ message: error instanceof Error ? error.message : String(error) }),
          })
        }),
      )
      .handle("devTools.commands.upsert", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          if (!ctx.payload.label.trim() || !ctx.payload.command.trim()) {
            return yield* new InvalidRequestError({
              message: "Le libellé et la commande sont obligatoires.",
              field: "command",
            })
          }
          return yield* Effect.tryPromise({
            try: () => upsertSavedCommand(storeFile, location.project.directory, ctx.payload),
            catch: (error) => new UnknownError({ message: error instanceof Error ? error.message : String(error) }),
          })
        }),
      )
      .handle("devTools.commands.remove", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          if (!ctx.query.id.trim()) {
            return yield* new InvalidRequestError({ message: "Identifiant requis.", field: "id" })
          }
          return yield* Effect.tryPromise({
            try: () => removeSavedCommand(storeFile, location.project.directory, ctx.query.id),
            catch: (error) => new UnknownError({ message: error instanceof Error ? error.message : String(error) }),
          })
        }),
      )
      .handle("devTools.commands.run", (ctx) =>
        Effect.gen(function* () {
          const location = yield* Location.Service
          const directory = location.project.directory
          if (!ctx.payload.command.trim()) {
            return yield* new InvalidRequestError({ message: "Commande vide.", field: "command" })
          }
          const targetCwd = ctx.payload.cwd?.trim() ? path.resolve(directory, ctx.payload.cwd.trim()) : directory
          const rel = path.relative(path.resolve(directory), targetCwd)
          if (rel.startsWith("..") || path.isAbsolute(rel)) {
            return yield* new InvalidRequestError({
              message: "Le répertoire d’exécution doit rester à l’intérieur du projet.",
              field: "cwd",
            })
          }
          return yield* Effect.tryPromise({
            try: () =>
              executeSavedCommand({
                id: ctx.payload.id,
                command: ctx.payload.command,
                cwd: targetCwd,
              }),
            catch: toServiceError,
          })
        }),
      )
  }),
)
