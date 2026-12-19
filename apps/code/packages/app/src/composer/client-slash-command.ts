export const APP_EXIT_ALIASES = [
  "quit",
  "q",
  "sortie",
  "sortir",
  "partir",
  "quitter",
  "fermer",
  "bye",
  "aurevoir",
  "au-revoir",
  "fin",
  "stop",
  "close",
  "end",
] as const

export const APP_SLASH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  exit: APP_EXIT_ALIASES,
  model: ["models", "modele", "modeles", "llm", "ia"],
  usage: ["quota", "quotas", "conso", "consommation", "limites", "budget", "credits"],
  login: ["auth", "account", "connexion", "connecter", "compte", "signin"],
  logout: ["deconnexion", "deconnecter", "signout", "disconnect"],
  update: ["upgrade", "maj", "mettre-a-jour", "actualiser"],
  reload: ["recharger", "rafraichir"],
  chat: ["discussion", "discuter", "parler"],
  agent: ["agents", "assistant", "bots"],
  secret: ["secrets", "cle", "cles"],
  new: ["nouveau", "nouvelle", "recommencer", "reset"],
  undo: ["annuler", "retour"],
  redo: ["retablir", "refaire"],
  compact: ["compacter", "resumer"],
  fork: ["dupliquer", "cloner", "branche"],
  export: ["exporter", "sauvegarder"],
  open: ["projects", "project", "projet", "projets", "ouvrir", "dossier"],
  mcp: ["mcps", "connecteurs", "outils"],
}

type ClientSlashCommand = {
  id: string
  trigger: string
  aliases?: readonly string[]
  arguments?: boolean
  type: "builtin" | "custom"
}

function matchesTrigger(item: Pick<ClientSlashCommand, "trigger" | "aliases">, name: string) {
  const normalized = name.toLowerCase()
  return (
    item.trigger.toLowerCase() === normalized ||
    item.aliases?.some((alias) => alias.toLowerCase() === normalized) === true
  )
}

export function parseSlashCommand(text: string) {
  if (!text.startsWith("/")) return
  const separator = text.search(/\s/)
  const name = text.slice(1, separator === -1 ? undefined : separator)

  return { name, input: separator === -1 ? "" : text.slice(separator).trim() }
}

export function parseClientSlashCommand(options: readonly ClientSlashCommand[], text: string) {
  const command = parseSlashCommand(text)

  if (!command) return
  const option = options.find((item) => item.type === "builtin" && item.arguments && matchesTrigger(item, command.name))

  if (!option) return

  return {
    id: option.id,
    input: command.input,
  }
}

export function resolveDirectClientSlashCommand(options: readonly ClientSlashCommand[], text: string) {
  const argMatch = parseClientSlashCommand(options, text)
  if (argMatch) return argMatch
  const command = parseSlashCommand(text)
  if (!command || command.input) return
  const option = options.find(
    (item) => item.type === "builtin" && !item.arguments && matchesTrigger(item, command.name),
  )
  if (!option) return
  return {
    id: option.id,
    input: "",
  }
}
