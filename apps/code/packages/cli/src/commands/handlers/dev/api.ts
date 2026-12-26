import { EOL } from "node:os"
import { intro, log, outro, select, text } from "@clack/prompts"
import {
  DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE,
  DEFAULT_MAI_CODE_API_BASE,
  clearStoredMaiDevApiConfig,
  describeMaiCodeApiBase,
  isInsecureRemoteApiBase,
  isMaiCodeDevApiOverrideAllowed,
  parseMaiCodeApiBaseInput,
  writeStoredMaiDevApiConfig,
} from "@mdevs/mai-auth"
import { Service } from "@mdevs/mai-client/effect/service"
import { Effect, Option } from "effect"
import { Runtime } from "../../../framework/runtime"
import { ServiceConfig } from "../../../services/service-config"
import { handlePromptErrors, prompt } from "../../../ui/prompt"
import { MAI_CODE_LOCAL } from "../../../version"
import { Commands } from "../../commands"

/**
 * Commande `mai dev api` : affiche ou sélectionne l'URL d'API mAI utilisée
 * par `apps/code` en mode développement (`bun dev`).
 */

function formatSourceLabel(status: ReturnType<typeof describeMaiCodeApiBase>): string {
  if (status.source === "env") return `variable d’environnement ${status.envVar}`
  if (status.source === "dev-config") {
    if (status.stored?.preset === "prod") return "sélection dev (Production)"
    if (status.stored?.preset === "local") return "sélection dev (Local)"
    if (status.stored?.preset === "preview") return "sélection dev (Preview Vercel)"
    return "sélection dev (URL personnalisée)"
  }
  return "défaut (Production)"
}

function formatStatusText(status: ReturnType<typeof describeMaiCodeApiBase>): string {
  const lines = [
    `URL d’API active : ${status.apiBase}`,
    `Source : ${formatSourceLabel(status)}`,
    `Fichier : ${status.configPath}`,
  ]
  if (status.source === "env") {
    lines.push(`Attention : ${status.envVar} surcharge la sélection enregistrée dans ce shell.`)
  }
  if (isInsecureRemoteApiBase(status.apiBase)) {
    lines.push("Attention : HTTP non chiffré hors loopback (le jeton de session transite en clair).")
  }
  return lines.join(EOL)
}

function stopLocalServiceBestEffort() {
  return ServiceConfig.registrationFile().pipe(
    Effect.flatMap((file) => Service.stop({ file })),
    Effect.ignore,
  )
}

function ensureLocalDevWritable() {
  if (MAI_CODE_LOCAL && isMaiCodeDevApiOverrideAllowed(process.env)) return Effect.void
  return Effect.fail(new Error("Cette commande est réservée au mode développement (bun dev)."))
}

function writeAndReport(
  target: string,
  format: "default" | "json",
  options: { readonly interactive?: boolean; readonly forcePreviewPreset?: boolean } = {},
) {
  return Effect.gen(function* () {
    yield* ensureLocalDevWritable()
    const before = describeMaiCodeApiBase(process.env).apiBase

    if (target === "reset" || target === "default" || target === "clear") {
      const updated = clearStoredMaiDevApiConfig(process.env)
      yield* stopLocalServiceBestEffort()
      const status = describeMaiCodeApiBase(process.env)
      if (format === "json") {
        process.stdout.write(JSON.stringify({ updated, reset: true, ...status }, null, 2) + EOL)
        return
      }
      const message = updated
        ? `Sélection réinitialisée : ${status.apiBase} (défaut).`
        : `Aucune sélection enregistrée. Défaut actif : ${status.apiBase}.`
      if (options.interactive) {
        log.success(message)
        outro("Redémarrez « bun dev » si nécessaire.")
      } else {
        process.stdout.write(message + EOL)
      }
      return
    }

    const parsed = parseMaiCodeApiBaseInput(target, process.env)
    if (!parsed.ok) {
      return yield* Effect.fail(new Error(parsed.error))
    }

    const saved = writeStoredMaiDevApiConfig(target, process.env, {
      forcePreset: options.forcePreviewPreset ? "preview" : undefined,
    })
    yield* stopLocalServiceBestEffort()
    const status = describeMaiCodeApiBase(process.env)

    if (format === "json") {
      process.stdout.write(JSON.stringify({ updated: true, saved, ...status }, null, 2) + EOL)
      return
    }

    const messages = [`URL d’API dev enregistrée : ${saved.apiBase} (${saved.preset}).`]
    if (status.source === "env") {
      messages.push(`Attention : ${status.envVar} reste prioritaire dans ce shell.`)
    }
    if (isInsecureRemoteApiBase(saved.apiBase)) {
      messages.push("Attention : HTTP non chiffré hors loopback (utilisez HTTPS hors réseau local de confiance).")
    }
    if (before !== saved.apiBase) {
      messages.push("Si l’environnement change de secret de session, reconnectez-vous avec « mai login ».")
    }

    if (options.interactive) {
      log.success(messages[0] ?? "")
      for (const note of messages.slice(1)) {
        log.warn(note)
      }
      outro("Serveur d’arrière-plan local arrêté pour prise en compte.")
    } else {
      process.stdout.write(messages.join(EOL) + EOL)
    }
  })
}

export default Runtime.handler(
  Commands.commands.dev.commands.api,
  Effect.fn("cli.dev.api")(function* (input) {
    if (!MAI_CODE_LOCAL || !isMaiCodeDevApiOverrideAllowed(process.env)) {
      process.stderr.write("Cette commande est réservée au mode développement (bun dev)." + EOL)
      process.exitCode = 1
      return
    }
    const rawTarget = Option.getOrUndefined(input.target)?.trim()
    const rawUrl = Option.getOrUndefined(input.url)?.trim()
    const lowerTarget = rawTarget?.toLowerCase()

    if (lowerTarget === "status" || lowerTarget === "show" || lowerTarget === "statut" || lowerTarget === "get") {
      const status = describeMaiCodeApiBase(process.env)
      process.stdout.write((input.format === "json" ? JSON.stringify(status, null, 2) : formatStatusText(status)) + EOL)
      return
    }

    if (rawTarget !== undefined) {
      const effectiveTarget =
        (lowerTarget === "preview" || lowerTarget === "vercel") && rawUrl
          ? rawUrl
          : lowerTarget && ["reset", "default", "clear"].includes(lowerTarget)
            ? lowerTarget
            : rawTarget
      const forcePreviewPreset = Boolean((lowerTarget === "preview" || lowerTarget === "vercel") && rawUrl)
      yield* writeAndReport(effectiveTarget, input.format, { forcePreviewPreset }).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            process.stderr.write(`${error instanceof Error ? error.message : String(error)}${EOL}`)
            process.exitCode = 1
          }),
        ),
      )
      return
    }

    if (input.format === "json" || !process.stdin.isTTY || !process.stdout.isTTY) {
      const status = describeMaiCodeApiBase(process.env)
      process.stdout.write((input.format === "json" ? JSON.stringify(status, null, 2) : formatStatusText(status)) + EOL)
      return
    }

    yield* Effect.gen(function* () {
      yield* ensureLocalDevWritable()
      const current = describeMaiCodeApiBase(process.env)
      intro("URL d’API de apps/code (bun dev)")
      log.info(formatStatusText(current))

      const choice = yield* prompt(() =>
        select<"prod" | "local" | "preview" | "custom" | "reset">({
          message: "Choisir l’API cible pour bun dev",
          options: [
            { value: "prod", label: "Production", hint: DEFAULT_MAI_CODE_API_BASE },
            { value: "local", label: "Local", hint: DEFAULT_LOCAL_DEV_MAI_CODE_API_BASE },
            {
              value: "preview",
              label: "Preview Vercel",
              hint: current.presets.preview ?? "saisir l’URL https://<preview>.vercel.app",
            },
            { value: "custom", label: "URL personnalisée", hint: "ex. http://127.0.0.1:3001" },
            { value: "reset", label: "Réinitialiser (défaut)", hint: "supprime la surcharge dev" },
          ],
        }),
      )

      if (choice === "preview") {
        const entered = yield* prompt(() =>
          text({
            message: "URL de la Preview Vercel (ou laisser l’URL mémorisée)",
            initialValue: current.presets.preview ?? "",
            placeholder: "https://m-ai-officiel-git-canary-mdevslabs.vercel.app",
            validate: (value) => {
              const check = parseMaiCodeApiBaseInput(value ?? "", process.env)
              return check.ok ? undefined : check.error
            },
          }),
        )
        yield* writeAndReport(entered.trim(), "default", { forcePreviewPreset: true, interactive: true })
        return
      }

      if (choice === "custom") {
        const entered = yield* prompt(() =>
          text({
            message: "URL HTTP(S) de l’API mAI",
            placeholder: "http://127.0.0.1:3001",
            validate: (value) => {
              const check = parseMaiCodeApiBaseInput(value ?? "", process.env)
              return check.ok ? undefined : check.error
            },
          }),
        )
        yield* writeAndReport(entered.trim(), "default", { interactive: true })
        return
      }

      yield* writeAndReport(choice, "default", { interactive: true })
    }).pipe(handlePromptErrors)
  }),
)
