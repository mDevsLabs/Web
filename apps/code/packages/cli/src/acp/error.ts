import { RequestError } from "@agentclientprotocol/sdk"
import { Schema } from "effect"

export class SessionNotFoundError extends Schema.TaggedError<SessionNotFoundError>()("ACPSessionNotFoundError", {
  sessionId: Schema.String,
}) {}

export class SessionDirectoryMismatchError extends Schema.TaggedError<SessionDirectoryMismatchError>()(
  "ACPSessionDirectoryMismatchError",
  { sessionId: Schema.String, cwd: Schema.String, directory: Schema.String },
) {}

export class InvalidConfigOptionError extends Schema.TaggedError<InvalidConfigOptionError>()(
  "ACPInvalidConfigOptionError",
  { configId: Schema.String },
) {}

export class InvalidModelError extends Schema.TaggedError<InvalidModelError>()("ACPInvalidModelError", {
  modelId: Schema.String,
  providerId: Schema.optional(Schema.String),
}) {}

export class InvalidEffortError extends Schema.TaggedError<InvalidEffortError>()("ACPInvalidEffortError", {
  effort: Schema.String,
}) {}

export class InvalidModeError extends Schema.TaggedError<InvalidModeError>()("ACPInvalidModeError", {
  mode: Schema.String,
}) {}

export class InvalidAdditionalDirectoryError extends Schema.TaggedError<InvalidAdditionalDirectoryError>()(
  "ACPInvalidAdditionalDirectoryError",
  { directory: Schema.String },
) {}

export class AuthRequiredError extends Schema.TaggedError<AuthRequiredError>()("ACPAuthRequiredError", {}) {}

export class UnknownAuthMethodError extends Schema.TaggedError<UnknownAuthMethodError>()("ACPUnknownAuthMethodError", {
  methodId: Schema.String,
}) {}

export class InvalidRequestError extends Schema.TaggedError<InvalidRequestError>()("ACPInvalidRequestError", {
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

export class ServiceFailureError extends Schema.TaggedError<ServiceFailureError>()("ACPServiceFailureError", {
  safeMessage: Schema.String,
  service: Schema.optional(Schema.String),
  errorName: Schema.optional(Schema.String),
  status: Schema.optional(Schema.Number),
  retryAfterMs: Schema.optional(Schema.Number),
}) {}

export class ServerUnavailableError extends Schema.TaggedError<ServerUnavailableError>()(
  "ACPServerUnavailableError",
  {},
) {}

export class CatalogNotReadyError extends Schema.TaggedError<CatalogNotReadyError>()("ACPCatalogNotReadyError", {
  reason: Schema.Literals(["models", "agents"]),
}) {
  override get message() {
    return this.reason === "models" ? "Aucun modèle disponible" : "Aucun agent principal disponible"
  }
}

export class CatalogLoadError extends Schema.TaggedError<CatalogLoadError>()("ACPCatalogLoadError", {
  cause: Schema.Defect(),
}) {}

export type CatalogError = CatalogNotReadyError | CatalogLoadError

export type Error =
  | SessionNotFoundError
  | SessionDirectoryMismatchError
  | InvalidConfigOptionError
  | InvalidModelError
  | InvalidEffortError
  | InvalidModeError
  | InvalidAdditionalDirectoryError
  | AuthRequiredError
  | UnknownAuthMethodError
  | InvalidRequestError
  | ServiceFailureError
  | ServerUnavailableError

export type Failure = Error | RequestError | CatalogError

export function toRequestError(error: Error): RequestError {
  switch (error._tag) {
    case "ACPSessionNotFoundError":
      return RequestError.invalidParams({ sessionId: error.sessionId }, `session introuvable : ${error.sessionId}`)
    case "ACPSessionDirectoryMismatchError":
      return RequestError.invalidParams(
        { sessionId: error.sessionId, cwd: error.cwd, directory: error.directory },
        `la session ${error.sessionId} n’appartient pas à cwd : ${error.cwd}`,
      )
    case "ACPInvalidConfigOptionError":
      return RequestError.invalidParams(
        { configId: error.configId },
        `option de configuration inconnue : ${error.configId}`,
      )
    case "ACPInvalidModelError":
      return RequestError.invalidParams(
        { providerId: error.providerId, modelId: error.modelId },
        `modèle introuvable : ${error.modelId}`,
      )
    case "ACPInvalidEffortError":
      return RequestError.invalidParams({ effort: error.effort }, `effort introuvable : ${error.effort}`)
    case "ACPInvalidModeError":
      return RequestError.invalidParams({ mode: error.mode }, `mode introuvable : ${error.mode}`)
    case "ACPInvalidAdditionalDirectoryError":
      return RequestError.invalidParams(
        { additionalDirectory: error.directory },
        `le répertoire supplémentaire doit être un chemin absolu sans caractères génériques : ${error.directory}`,
      )
    case "ACPAuthRequiredError":
      return RequestError.authRequired({}, "authentification fournisseur requise")
    case "ACPUnknownAuthMethodError":
      return RequestError.invalidParams(
        { methodId: error.methodId },
        `méthode d’authentification inconnue : ${error.methodId}`,
      )
    case "ACPInvalidRequestError":
      return RequestError.invalidParams(error.field ? { field: error.field } : {}, error.message)
    case "ACPServiceFailureError": {
      const data = {
        ...(error.service ? { service: error.service } : {}),
        ...(error.errorName ? { errorName: error.errorName } : {}),
        ...(error.status !== undefined ? { status: error.status } : {}),
        ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
      }
      if (error.service === "session" && error.errorName === "provider.quota")
        return new RequestError(-32003, error.safeMessage, data)
      return RequestError.internalError(data, error.safeMessage)
    }
    case "ACPServerUnavailableError":
      return RequestError.internalError({ errorName: "ServerUnavailable" }, "Le serveur mAICLI est indisponible")
  }
  const exhaustive: never = error
  return exhaustive
}

export function fromUnknown(error: unknown) {
  const errorName = error instanceof Error ? error.name : undefined
  return new ServiceFailureError({ safeMessage: "Défaillance interne du service", errorName })
}

export * as ACPError from "./error"
