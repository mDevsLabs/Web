export * as Formatter from "./formatter.js"

import { Context, Effect, Layer } from "effect"
import { ChildProcess } from "effect/process"
import path from "path"
import { makeLocationNode } from "@mdevs/mai-util/effect/app-node"
import { AppProcess } from "@mdevs/mai-util/process"
import type { FileAccess } from "./file-access.js"
import { Location } from "./location.js"
import type { Info } from "./formatter/builtins.js"
import { buildAllowlistedChildEnv } from "./security/child-env-sanitize.js"
import { isUntrustedOrProjectOrigin } from "./security/workspace-trust.js"
import { State } from "./state.js"

type Data = {
  formatters: Info[]
}

export type Editor = {
  set: (formatter: Info) => void
  remove: (name: string) => void
}

export interface FileFormatContext {
  readonly agent?: string
  readonly isPlanMode?: boolean
}

export interface Interface extends State.Transformable<Editor> {
  readonly file: (target: FileAccess.Target, context?: FileFormatContext) => Effect.Effect<boolean>
}

export class Service extends Context.Service<Service, Interface>()("@mdevs/mai-v2/Formatter") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const location = yield* Location.Service
    const processes = yield* AppProcess.Service
    const commands = new WeakMap<Info, string[] | false>()
    const state = State.create<Data, Editor>({
      name: "formatter",
      initial: () => ({ formatters: [] }),
      editor: (editor) => ({
        set: (formatter) => {
          const index = editor.formatters.findIndex((item) => item.name === formatter.name)
          if (index === -1) editor.formatters.push(formatter)
          else editor.formatters[index] = formatter
        },
        remove: (name) => {
          editor.formatters = editor.formatters.filter((formatter) => formatter.name !== name)
        },
      }),
    })

    const command = Effect.fnUntraced(function* (formatter: Info) {
      const cached = commands.get(formatter)
      if (cached !== undefined) return cached
      const result = yield* formatter.enabled
      if (result !== false) commands.set(formatter, result)
      return result
    })

    const file = Effect.fn("Formatter.file")(function* (target: FileAccess.Target, context?: FileFormatContext) {
      // A formatter is the server's own child, acting on the server's own disk.
      if (!target.environment.local) return false
      const isPlanMode = context?.isPlanMode === true || context?.agent === "plan"
      const filepath = target.absolute
      const extension = path.extname(filepath)
      const matching = state.get().formatters.filter((formatter) => formatter.extensions.includes(extension))

      for (const formatter of matching) {
        // SEC-04 : aucune commande de formatter d'origine projet/non-confiance en mode Plan.
        if (isPlanMode && formatter.origin && isUntrustedOrProjectOrigin(formatter.origin)) {
          yield* Effect.logWarning("formatage ignoré en mode Plan (commande issue du projet)", {
            formatter: formatter.name,
            origin: formatter.origin,
            file: filepath,
          })
          continue
        }
        const enabled = yield* command(formatter)
        if (enabled === false) continue
        const cmd = enabled.map((argument) => argument.replace("$FILE", filepath))
        yield* Effect.logInfo("formatting file", { file: filepath, command: cmd })
        const result = yield* processes
          .run(
            ChildProcess.make(cmd[0], cmd.slice(1), {
              cwd: location.directory,
              // SEC-04 / SEC-48 : environnement minimal en allowlist, jamais extendEnv: true.
              env: buildAllowlistedChildEnv(process.env, formatter.environment),
              extendEnv: false,
              stdin: "ignore",
              stdout: "ignore",
              stderr: "ignore",
            }),
          )
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("failed to format file", {
                file: filepath,
                command: cmd,
                error: error.message,
              }).pipe(Effect.as(undefined)),
            ),
          )
        if (!result) continue
        if (result.exitCode === 0) return true
        yield* Effect.logWarning("formatter exited unsuccessfully", {
          file: filepath,
          command: cmd,
          exitCode: result.exitCode,
        })
      }
      return false
    })

    return Service.of({ transform: state.transform, reload: state.reload, file })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Location.node, AppProcess.node],
})
