import { isRecord } from "./record"

type ConfigIssue = { message: string; path: string[] }

export function cliErrorMessage(input: unknown): string | undefined {
  if (input instanceof Error && isRecord(input.cause) && "body" in input.cause) {
    const formatted = cliErrorMessage(input.cause.body)
    if (formatted) return formatted
  }

  if (tagged(input, "CliError")) {
    if (typeof input.exitCode === "number") process.exitCode = input.exitCode
    return field(input, "message") ?? ""
  }
  if (tagged(input, "AccountServiceError") || tagged(input, "AccountTransportError")) {
    return field(input, "message") ?? ""
  }

  const model = configData(input, "ProviderModelNotFoundError")
  if (model) {
    const suggestions = Array.isArray(model.suggestions)
      ? model.suggestions.filter((item): item is string => typeof item === "string")
      : []
    return [
      `Modèle introuvable : ${field(model, "providerID")}/${field(model, "modelID")}`,
      ...(suggestions.length ? ["Vouliez-vous dire : " + suggestions.join(", ")] : []),
      "Essayez : `mai models` pour lister les modèles disponibles",
      "Ou vérifiez les noms de compte et de modèle dans votre configuration (mai.json)",
    ].join("\n")
  }

  const provider = configData(input, "ProviderInitError")
  if (provider)
    return `Échec de l’initialisation du compte « ${field(provider, "providerID")} ». Vérifiez vos identifiants et la configuration.`

  const json = configData(input, "ConfigJsonError")
  if (json) {
    const message = field(json, "message")
    return (
      `Le fichier de configuration ${field(json, "path")} n’est pas un JSON(C) valide` +
      (message ? ` : ${message}` : "")
    )
  }

  const directory = configData(input, "ConfigDirectoryTypoError")
  if (directory) {
    return `Le dossier « ${field(directory, "dir")} » dans ${field(directory, "path")} n’est pas valide. Renommez-le en « ${field(directory, "suggestion")} » ou supprimez-le.`
  }

  const frontmatter = configData(input, "ConfigFrontmatterError")
  if (frontmatter) return field(frontmatter, "message") ?? ""

  const invalid = configData(input, "ConfigInvalidError")
  if (invalid) {
    const path = field(invalid, "path")
    const message = field(invalid, "message")
    const issues = Array.isArray(invalid.issues)
      ? invalid.issues.filter((issue): issue is ConfigIssue => {
          return (
            isRecord(issue) &&
            typeof issue.message === "string" &&
            Array.isArray(issue.path) &&
            issue.path.every((item) => typeof item === "string")
          )
        })
      : []
    return [
      `Configuration invalide${path && path !== "config" ? ` dans ${path}` : ""}` + (message ? ` : ${message}` : ""),
      ...issues.map((issue) => "↳ " + issue.message + " " + issue.path.join(".")),
    ].join("\n")
  }

  if (tagged(input, "UICancelledError") || named(input, "UICancelledError")) return ""
  return undefined
}

function tagged(input: unknown, tag: string): input is Record<string, unknown> {
  return isRecord(input) && input._tag === tag
}

function named(input: unknown, name: string) {
  return isRecord(input) && (input.name === name || input._tag === name)
}

function configData(input: unknown, tag: string) {
  if (!isRecord(input)) return undefined
  if (input.name === tag && isRecord(input.data)) return input.data
  if (input._tag === tag) return input
  return undefined
}

function field(input: Record<string, unknown>, key: string) {
  return typeof input[key] === "string" ? input[key] : undefined
}

export function errorFormat(error: unknown): string {
  if (error instanceof Error) {
    return error.stack ?? `${error.name}: ${error.message}`
  }

  if (typeof error === "object" && error !== null) {
    try {
      const json = JSON.stringify(error, null, 2)
      // Plain objects whose own properties are all non-enumerable (or empty)
      // serialize to "{}", which prints as a useless bare `{}` on stderr.
      // Fall back to a custom toString first, then to ctor name + own prop names.
      if (json === "{}") {
        const str = String(error)
        if (str && str !== "[object Object]") return str
        const ctor = error.constructor?.name
        const prefix = ctor && ctor !== "Object" ? ctor : "Error"
        const names = Object.getOwnPropertyNames(error)
        return names.length === 0 ? `${prefix} (no message)` : `${prefix} { ${names.join(", ")} }`
      }
      return json
    } catch {
      return "Unexpected error (unserializable)"
    }
  }

  return String(error)
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.message) return error.message
    if (error.name) return error.name
  }

  if (isRecord(error) && typeof error.message === "string" && error.message) {
    return error.message
  }

  if (isRecord(error) && isRecord(error.data) && typeof error.data.message === "string" && error.data.message) {
    return error.data.message
  }

  const text = String(error)
  if (text && text !== "[object Object]") return text

  const formatted = errorFormat(error)
  if (formatted) return formatted
  return "unknown error"
}

const stripLeadingErrorPrefix = (value: string): string => {
  let current = value.trim()
  for (let i = 0; i < 3; i += 1) {
    const next = current.replace(/^(?:Error|Erreur)\s*:\s*/i, "").trim()
    if (next === current) break
    current = next
  }
  return current
}

const parseJsonEnvelope = (text: string): unknown => {
  const tryParse = (candidate: string): unknown => {
    try {
      return JSON.parse(candidate)
    } catch {
      return undefined
    }
  }
  const direct = tryParse(text)
  if (typeof direct === "string") return tryParse(direct.trim())
  if (direct !== undefined) return direct
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start !== -1 && end > start) {
    const sliced = tryParse(text.slice(start, end + 1))
    if (typeof sliced === "string") return tryParse(sliced.trim())
    return sliced
  }
  return undefined
}

const extractEnvelopeMessage = (envelope: unknown): string | undefined => {
  if (!isRecord(envelope)) return undefined
  if (isRecord(envelope.error)) {
    if (typeof envelope.error.message === "string" && envelope.error.message.trim()) {
      return envelope.error.message.trim()
    }
    if (typeof envelope.error.code === "string" && envelope.error.code.trim()) {
      return envelope.error.code.trim()
    }
    if (typeof envelope.error.type === "string" && envelope.error.type.trim()) {
      return envelope.error.type.trim()
    }
  }
  if (typeof envelope.error === "string" && envelope.error.trim()) {
    return envelope.error.trim()
  }
  if (typeof envelope.message === "string" && envelope.message.trim()) {
    return envelope.message.trim()
  }
  return undefined
}

/**
 * Normalise un message d'erreur pour l'affichage utilisateur TUI :
 * déplie les enveloppes JSON éventuelles et retire les préfixes anglais redondants.
 */
export function formatDisplayError(error: unknown): string {
  const raw = cliErrorMessage(error) ?? errorMessage(error)
  const stripped = stripLeadingErrorPrefix(raw)
  const parsed = parseJsonEnvelope(stripped)
  const extracted = extractEnvelopeMessage(parsed)
  const clean = stripLeadingErrorPrefix(extracted ?? stripped)
  if (!clean || clean === "unknown error") return "erreur inconnue"
  if (clean === "Unexpected error (unserializable)") return "Erreur inattendue"
  return clean
}

export function formatSessionError(error: unknown): string {
  const text = formatDisplayError(error)
  return /^erreur(?:\s*:|\b)/i.test(text) ? text : `Erreur : ${text}`
}
