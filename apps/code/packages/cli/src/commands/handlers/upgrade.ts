import { confirm, intro, log, outro, spinner } from "@clack/prompts"
import { Effect, Option } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import {
  AUTO_UPDATE_METHODS,
  MAI_INSTALL_SCRIPT_URL,
  MAI_RELEASES_PAGE_URL,
  Updater,
  type DownloadProgress,
  applyMaiUpdate,
  extractSemverFromTag,
  fetchLatestMaiRelease,
} from "../../services/updater"
import { handlePromptErrors, prompt } from "../../ui/prompt"
import { MAI_CODE_VERSION } from "../../version"

function formatProgressBar(progress: DownloadProgress): string {
  const width = 24
  const pct = progress.percent ?? 0
  const filled = Math.round((pct / 100) * width)
  const bar = `${"█".repeat(filled)}${"░".repeat(Math.max(0, width - filled))}`
  const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
  const sizeLabel =
    progress.totalBytes && progress.totalBytes > 0
      ? `${mb(progress.downloadedBytes)} / ${mb(progress.totalBytes)}`
      : mb(progress.downloadedBytes)
  const noColor = Boolean(process.env.NO_COLOR)
  const coloredBar = noColor ? bar : `\x1b[38;2;155;135;245m${bar}\x1b[0m`
  return `Téléchargement mAICLI [${coloredBar}] ${String(pct).padStart(3)}% (${sizeLabel})`
}

function summarizeChangelog(notes: string | undefined): string | undefined {
  if (!notes) return undefined
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8)
  return lines.length > 0 ? lines.join("\n") : undefined
}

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
          intro(`Mise à jour mAICLI (${MAI_CODE_VERSION})`)
          log.error(invalid)
          outro(MAI_RELEASES_PAGE_URL)
          return
        }
        process.stderr.write(`${invalid}\n`)
        process.exitCode = 1
        return
      }

      let message = ""
      let releaseNotes: string | undefined
      if (!targetVersion) {
        const status = yield* updater.check()
        if (!status) {
          message = `mAICLI (${MAI_CODE_VERSION}) est déjà à jour.`
        } else if (status.type === "unavailable") {
          message = status.message
        } else if (status.type === "installed") {
          message = `mAICLI ${status.version} installé.`
        } else {
          targetVersion = status.version
          releaseNotes = status.notes
          message = `mAICLI ${status.version} est disponible (version actuelle : ${MAI_CODE_VERSION}). Mettez à jour via mAI Desktop, « curl -fsSL ${MAI_INSTALL_SCRIPT_URL} | bash » ou ${MAI_RELEASES_PAGE_URL}.`
        }
      } else {
        message = `Mise à jour de mAICLI vers ${targetVersion}…`
      }

      if (input.changelog && !releaseNotes) {
        const latest = yield* Effect.promise(() => fetchLatestMaiRelease())
        if (latest.ok) releaseNotes = latest.notes
      }

      const changelogSummary = summarizeChangelog(releaseNotes)
      if ((input.changelog || (targetVersion && interactive)) && changelogSummary) {
        if (interactive) {
          log.info(`Nouveautés :\n${changelogSummary}`)
        } else {
          process.stdout.write(`Nouveautés :\n${changelogSummary}\n`)
        }
      }

      if (input.check) {
        if (interactive) {
          intro(`Vérification mAICLI (${MAI_CODE_VERSION})`)
          log.info(message)
          outro(MAI_RELEASES_PAGE_URL)
          return
        }
        process.stdout.write(`${message}\n`)
        return
      }

      if (targetVersion && detectedMethod && AUTO_UPDATE_METHODS.has(detectedMethod)) {
        const shouldProceed =
          !interactive || input.yes || requestedTarget
            ? true
            : yield* prompt(() =>
                confirm({
                  message: `Installer mAICLI ${targetVersion} via ${detectedMethod} ?`,
                  initialValue: true,
                }),
              )

        if (!shouldProceed) {
          outro("Mise à jour annulée.")
          return
        }

        const spin = interactive ? spinner() : undefined
        spin?.start(`Installation de mAICLI ${targetVersion} (${detectedMethod})…`)
        const useDirectCurl = detectedMethod === "curl" && interactive && Boolean(spin)
        const applied = yield* (
          useDirectCurl
            ? Effect.tryPromise(() =>
                applyMaiUpdate(targetVersion!, "curl", {
                  onProgress: (progress) => spin?.message(formatProgressBar(progress)),
                }),
              )
            : updater.upgrade(detectedMethod, targetVersion)
        ).pipe(
          Effect.map(() => ({ ok: true as const })),
          Effect.catch((err: unknown) =>
            Effect.succeed({
              ok: false as const,
              reason: err instanceof Error ? err.message : String(err),
            }),
          ),
        )
        if (applied.ok) {
          spin?.stop(`mAICLI ${targetVersion} installé.`)
          message = `mAICLI ${targetVersion} installé avec succès.`
        } else {
          spin?.stop("Mise à jour automatique impossible.")
          message = `mAICLI ${targetVersion} est disponible (actuelle : ${MAI_CODE_VERSION}). ${applied.reason}`
        }
      }

      if (interactive) {
        intro(`Mise à jour mAICLI (${MAI_CODE_VERSION})`)
        log.info(message)
        outro(MAI_RELEASES_PAGE_URL)
        return
      }

      process.stdout.write(`${message}\n`)
    },
    (effect) => handlePromptErrors(effect),
  ),
)
