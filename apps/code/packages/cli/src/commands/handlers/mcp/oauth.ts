import { log, spinner, text } from "@clack/prompts"
import {
  type FormAnswer,
  type IntegrationAttempt,
  type IntegrationInfo,
  type IntegrationOAuthMethod,
  type MaiCodeClient,
} from "@mdevs/mai-client"
import { Effect } from "effect"
import { openUrl, prompt, requireInteractive } from "../../../ui/prompt"
import { location, request } from "../auth/shared"

/**
 * Flux OAuth dédié exclusivement aux serveurs MCP distants (`mai mcp auth`).
 * Aucune authentification de fournisseur de modèles n'est gérée ici.
 */
export const oauthLogin = Effect.fn("cli.mcp.oauth-login")(function* (
  client: MaiCodeClient,
  integration: IntegrationInfo,
  method: IntegrationOAuthMethod,
  answer?: FormAnswer,
  label?: string,
) {
  const start = spinner()
  start.start(`Initialisation OAuth MCP (${integration.name})...`)
  const connected = yield* request((signal) =>
    client.integration.oauth.connect(
      {
        integrationID: integration.id,
        methodID: method.id,
        location,
        ...(answer ? { answer } : {}),
        ...(label ? { label } : {}),
      },
      { signal },
    ),
  ).pipe(
    Effect.tap(() => Effect.sync(() => start.stop("Lien d'autorisation prêt."))),
    Effect.tapCause(() => Effect.sync(() => start.stop("Échec de l'initialisation OAuth.", 1))),
  )

  const attempt: IntegrationAttempt = connected.data
  let settled = false

  yield* Effect.ensuring(
    Effect.gen(function* () {
      log.info(`URL d'autorisation : ${attempt.url}`)
      if (attempt.instructions) {
        log.info(attempt.instructions)
      }
      yield* openUrl(attempt.url)

      if (attempt.mode === "code") {
        yield* requireInteractive("Un code d'autorisation OAuth est requis.")
        const code: string = yield* prompt(() =>
          text({
            message: "Code d'autorisation OAuth",
            validate: (value) => ((value ?? "").trim().length > 0 ? undefined : "Le code est obligatoire."),
          }),
        )
        const completing = spinner()
        completing.start("Finalisation OAuth MCP...")
        yield* request((signal) =>
          client.integration.oauth.complete(
            {
              integrationID: integration.id,
              attemptID: attempt.attemptID,
              location,
              code: code.trim(),
            },
            { signal },
          ),
        ).pipe(
          Effect.tap(() => Effect.sync(() => completing.stop("Serveur MCP connecté."))),
          Effect.tapCause(() => Effect.sync(() => completing.stop("Échec de validation OAuth.", 1))),
        )
        settled = true
        return
      }

      const waiting = spinner()
      waiting.start("En attente de l'autorisation dans le navigateur...")
      try {
        while (true) {
          const polled = yield* request((signal) =>
            client.integration.oauth.status(
              {
                integrationID: integration.id,
                attemptID: attempt.attemptID,
                location,
              },
              { signal },
            ),
          )
          const status = polled.data
          if (status.status === "complete") {
            waiting.stop("Serveur MCP connecté.")
            settled = true
            return
          }
          if (status.status === "failed") {
            waiting.stop(status.message || "Autorisation refusée.", 1)
            return yield* Effect.fail(new Error(status.message || "Autorisation OAuth refusée."))
          }
          if (status.status === "expired") {
            waiting.stop("Autorisation expirée.", 1)
            return yield* Effect.fail(new Error("La demande d'autorisation OAuth a expiré."))
          }
          yield* Effect.sleep("500 millis")
        }
      } catch (error) {
        waiting.stop("Interruption OAuth.", 1)
        throw error
      }
    }),
    settled
      ? Effect.void
      : request((signal) =>
          client.integration.oauth.cancel(
            {
              integrationID: integration.id,
              attemptID: attempt.attemptID,
              location,
            },
            { signal },
          ),
        ).pipe(Effect.ignore),
  )
})
