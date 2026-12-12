import { intro, log, outro, spinner } from "@clack/prompts"
import { Effect, Option } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import {
  MAI_INSTALL_SCRIPT_URL,
  MAI_RELEASES_PAGE_URL,
  Updater,
  extractSemverFromTag,
} from "../../services/updater"
import { handlePromptErrors } from "../../ui/prompt"
import { MAI_CODE_VERSION } from "../../version"

const AUTO_UPDATE_METHODS = new Set<Updater.Method>(["curl", "npm", "pnpm"])

export default Runtime.handler(
  Commands.commands.upgrade,
  Effect.fn("cli.upgrade")(
    function* (input) {
      const updater = yield* Updater.Service
      const requestedTarget = Option.getOrUndefined(input.target)
      const explicitMethod = Option.getOrUndefined(input.method)
      const detectedMethod = explicitMethod ?? (yield* updater.method())
      const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)

      let targetVersion = requestedTarget ? extractSemverFromTag(requestedTarget) : undefined
      if (requestedTarget && !targetVersion) {
        const invalid = `Version cible invalide : ${requestedTarget}`
        if (interactive) {
          intro(`Mise à jour mAI Code (${MAI_CODE_VERSION})`)
          log.error(invalid)
          outro(MAI_RELEASES_PAGE_URL)
          return
        }
        process.stderr.write(`${invalid}\n`)
        process.exitCode = 1
        return
      }

      let message: string
      if (!targetVersion) {
        const status = yield* updater.check()
        if (!status) {
          message = `mAI Code (${MAI_CODE_VERSION}) est déjà à jour.`
        } else if (status.type === "unavailable") {
          message = status.message
        } else if (status.type === "installed") {
          message = `mAI Code ${status.version} installé.`
        } else {
          targetVersion = status.version
          message = `mAI Code ${status.version} est disponible (version actuelle : ${MAI_CODE_VERSION}). Mettez à jour via mAI Desktop, « curl -fsSL ${MAI_INSTALL_SCRIPT_URL} | bash » ou ${MAI_RELEASES_PAGE_URL}.`
        }
      } else {
        message = `Mise à jour de mAI Code vers ${targetVersion}…`
      }

      if (targetVersion && detectedMethod && AUTO_UPDATE_METHODS.has(detectedMethod)) {
        const spin = interactive ? spinner() : undefined
        spin?.start(`Installation de mAI Code ${targetVersion} (${detectedMethod})…`)
        const applied = yield* updater.upgrade(detectedMethod, targetVersion).pipe(
          Effect.map(() => ({ ok: true as const })),
          Effect.catch((err: unknown) =>
            Effect.succeed({
              ok: false as const,
              reason: err instanceof Error ? err.message : String(err),
            }),
          ),
        )
        if (applied.ok) {
          spin?.stop(`mAI Code ${targetVersion} installé.`)
          message = `mAI Code ${targetVersion} installé avec succès.`
        } else {
          spin?.stop("Mise à jour automatique impossible.")
          message = `mAI Code ${targetVersion} est disponible (actuelle : ${MAI_CODE_VERSION}). ${applied.reason}`
        }
      }

      if (interactive) {
        intro(`Mise à jour mAI Code (${MAI_CODE_VERSION})`)
        log.info(message)
        outro(MAI_RELEASES_PAGE_URL)
        return
      }

      process.stdout.write(`${message}\n`)
    },
    (effect) => handlePromptErrors(effect),
  ),
)
