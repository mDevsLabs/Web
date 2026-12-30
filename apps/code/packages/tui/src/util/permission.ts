import { Locale } from "./locale"
import { canonicalToolName, finiteNumber, webSearchProviderLabel } from "./tool-display"

type Dict = Record<string, unknown>

export type PermissionPresentation = {
  icon: string
  title: string
  lines: string[]
  diff?: string
  patch?: string
  file?: string
}

export type PermissionPresentationInput = {
  action: string
  resources: ReadonlyArray<unknown>
  metadata?: unknown
  input?: unknown
  toolMetadata?: unknown
}

export function permissionPresentation(
  source: PermissionPresentationInput,
  formatPath: (value: string) => string = (value) => value,
): PermissionPresentation {
  const action = canonicalToolName(source.action)
  const input = normalizeInput(action, source.input)
  const metadata = { ...dict(source.toolMetadata), ...dict(source.metadata) }
  const resources = source.resources.filter((item): item is string => typeof item === "string")

  if (action === "edit") {
    const file = text(input.path) || resources[0] || ""
    const first = dict(Array.isArray(metadata.files) ? metadata.files[0] : undefined)
    const diff = text(first.patch) || text(first.diff) || text(metadata.diff) || undefined
    return {
      icon: "→",
      title: `Modifier ${formatPath(file)}`,
      lines: [],
      diff,
      patch: diff ? undefined : text(input.patchText) || undefined,
      file,
    }
  }

  if (action === "read" || action === "list") {
    const value = text(input.path) || resources[0] || ""
    const title = action === "read" ? "Lire" : "Lister"
    return {
      icon: "→",
      title: `${title} ${formatPath(value)}`,
      lines: value ? [`Chemin : ${formatPath(value)}`] : [],
    }
  }

  if (action === "glob" || action === "grep") {
    const pattern = text(input.pattern) || resources[0] || ""
    const title = action === "glob" ? "Glob" : "Grep"
    return {
      icon: "✱",
      title: `${title} "${pattern}"`,
      lines: pattern ? [`Motif : ${pattern}`] : [],
    }
  }

  if (action === "shell") {
    const command = text(input.command)
    return {
      icon: "#",
      title: "Commande shell",
      lines: command ? [`$ ${command}`] : resources.map((item) => `$ ${item}`),
    }
  }

  if (action === "subagent") {
    const agent = text(input.agent) || "general"
    const description = text(input.description)
    return {
      icon: "#",
      title: `Sous-agent ${Locale.titlecase(agent)}`,
      lines: description ? [`◉ ${description}`] : [],
    }
  }

  if (action === "webfetch") {
    const url = text(input.url) || text(metadata.url)
    return {
      icon: "%",
      title: `WebFetch ${url}`,
      lines: url ? [`URL : ${url}`] : [],
    }
  }

  if (action === "websearch") {
    const query = text(input.query) || text(metadata.query)
    const title = webSearchProviderLabel(metadata.provider)
    return {
      icon: "◈",
      title: query ? `${title} "${query}"` : title,
      lines: query ? [`Requête : ${query}`] : [],
    }
  }

  if (action === "lsp") {
    const file = text(input.path)
    const operation = text(input.operation) || "requête"
    const line = finiteNumber(input.line)
    const character = finiteNumber(input.character)
    const position = line !== undefined && character !== undefined ? `${line}:${character}` : undefined
    return {
      icon: "→",
      title: `LSP ${operation}${file ? ` ${formatPath(file)}${position ? `:${position}` : ""}` : ""}`,
      lines: [
        ...(input.operation ? [`Opération : ${operation}`] : []),
        ...(file ? [`Chemin : ${formatPath(file)}`] : []),
        ...(position ? [`Position : ${position}`] : []),
      ],
    }
  }

  if (action === "external_directory") {
    const raw = text(metadata.parentDir) || text(metadata.filepath) || resources[0] || ""
    const directory = wildcardDirectory(raw)
    return {
      icon: "←",
      title: `Accéder au répertoire externe ${formatPath(directory)}`,
      lines: resources.map((item) => `- ${item}`),
    }
  }

  if (action === "mai_api") {
    const req = dict(metadata.input)
    const target = text(req.method) && text(req.url) ? `${text(req.method)} ${text(req.url)}` : resources[0] || ""
    const directory = text(req.directory)
    const body = text(req.body)
    return {
      icon: "%",
      title: target ? `API mAI Code ${target}` : "API mAI Code",
      lines: [
        ...(target ? [`Requête : ${target}`] : []),
        ...(directory ? [`Répertoire : ${formatPath(directory)}`] : []),
        ...(body ? [`Corps : ${body}`] : []),
      ],
    }
  }

  if (action === "handoff") {
    const message = text(metadata.message) || text(input.message)
    return {
      icon: "→",
      title: "Envoyer à l’agent principal",
      lines: message ? message.split("\n") : [],
    }
  }

  if (action === "artifact_publish") {
    return {
      icon: "↑",
      title: `Publier "${text(metadata.title)}" vers ${text(metadata.destination)} (${text(metadata.visibility)})`,
      lines: [],
    }
  }

  if (action === "doom_loop") {
    return {
      icon: "⟳",
      title: "Continuer après des échecs répétés",
      lines: ["Cela maintient la session active malgré des échecs répétés."],
    }
  }

  return {
    icon: "⚙",
    title: `Appeler l’outil ${source.action}`,
    lines: [`Outil : ${source.action}`],
  }
}

function wildcardDirectory(value: string) {
  const wildcard = value.indexOf("*")
  if (wildcard === -1) return value
  const prefix = value.slice(0, wildcard)
  if (/^[\\/]+$/.test(prefix) || /^[A-Za-z]:[\\/]$/.test(prefix)) return prefix
  return prefix.replace(/[\\/]+$/, "")
}

/** Extrait le nom de programme/préfixe d'un motif de permission (`dpkg *` → `dpkg`). */
function patternAnchor(pattern: string): string {
  const cleaned = pattern.replace(/\*+$/, "").trim()
  return cleaned || pattern.trim()
}

/** Déduplique les motifs et les ordonne selon leur ordre d'apparition dans la commande. */
export function orderPermissionPatterns(save: ReadonlyArray<string>, command?: string): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const raw of save) {
    const item = raw.trim()
    if (!item || seen.has(item)) continue
    seen.add(item)
    unique.push(item)
  }
  if (!command || unique.length <= 1) return unique
  const lower = command.toLowerCase()
  const pos = (pattern: string) => {
    const anchor = patternAnchor(pattern).toLowerCase()
    if (!anchor) return Number.POSITIVE_INFINITY
    const escaped = anchor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const match = new RegExp(`(?:^|[\\s|;&(])${escaped}(?:$|[\\s|;&)])`).exec(lower)
    if (match) return match.index
    const idx = lower.indexOf(anchor)
    return idx === -1 ? Number.POSITIVE_INFINITY : idx
  }
  return unique
    .map((item, index) => ({ item, index, order: pos(item) }))
    .toSorted((a, b) => (a.order !== b.order ? a.order - b.order : a.index - b.index))
    .map((entry) => entry.item)
}

export function permissionAlwaysSections(input: { action: string; save?: ReadonlyArray<string>; command?: string }): {
  heading: string
  patterns: string[]
} {
  const ordered = orderPermissionPatterns(input.save ?? [], input.command)
  if (ordered.length === 1 && ordered[0] === "*") {
    return {
      heading: `Cela autorisera toujours ${input.action} pour ce projet.`,
      patterns: [],
    }
  }
  return {
    heading: "Cela autorisera toujours les motifs suivants pour ce projet.",
    patterns: ordered,
  }
}

export function permissionAlwaysLines(input: {
  action: string
  save?: ReadonlyArray<string>
  command?: string
}): string[] {
  const { heading, patterns } = permissionAlwaysSections(input)
  if (patterns.length === 0) return [heading]
  return [heading, ...patterns.map((item) => `- ${item}`)]
}

export function permissionOptionLabel(option: "once" | "always" | "reject" | "confirm" | "cancel", compact = false) {
  if (compact) {
    if (option === "once") return "Une fois"
    if (option === "always") return "Toujours"
    if (option === "reject") return "Refuser"
    if (option === "confirm") return "Confirmer"
    return "Annuler"
  }
  if (option === "once") return "Autoriser une fois"
  if (option === "always") return "Toujours autoriser"
  if (option === "reject") return "Refuser"
  if (option === "confirm") return "Confirmer"
  return "Annuler"
}

function normalizeInput(action: string, value: unknown): Dict {
  const input = dict(value)
  const path = text(input.path) || text(input.filePath) || text(input.filepath)
  const agent = text(input.agent) || text(input.subagent_type)
  return {
    ...input,
    ...(["read", "edit", "list", "lsp"].includes(action) && path ? { path } : {}),
    ...(action === "subagent" && agent ? { agent } : {}),
  }
}

function dict(value: unknown): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Dict
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}
