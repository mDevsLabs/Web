/**
 * Dictionnaire centralisé des alias et synonymes de commandes slash (FR/EN) pour mAICLI.
 */

export const EXIT_BARE_WORDS = [
  "exit",
  "quit",
  "sortie",
  "sortir",
  "partir",
  "quitter",
  "fermer",
  "bye",
  "aurevoir",
  "au-revoir",
  "fin",
  ":q",
  ":wq",
] as const

export const EXIT_SLASH_ALIASES = [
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

const EXIT_BARE_SET = new Set<string>(EXIT_BARE_WORDS)
const EXIT_SLASH_SET = new Set<string>(["exit", ...EXIT_SLASH_ALIASES, ":q", ":wq"])

export const SLASH_COMMAND_ALIASES: Readonly<Record<string, readonly string[]>> = {
  exit: EXIT_SLASH_ALIASES,
  sessions: ["resume", "continue", "historique", "reprendre", "conversations", "conv"],
  new: ["nouveau", "nouvelle", "recommencer", "reset"],
  clear: ["effacer", "nettoyer", "cls", "vider", "raz"],
  open: ["projects", "project", "projet", "projets", "ouvrir", "dossier"],
  models: ["model", "modele", "modeles", "llm", "ia"],
  model: ["models", "modele", "modeles", "llm", "ia"],
  agent: ["agents", "assistant", "bots"],
  agents: ["agent", "assistant", "bots"],
  usage: ["quota", "quotas", "conso", "consommation", "limites", "budget", "credits"],
  mcps: ["mcp", "connecteurs", "outils"],
  mcp: ["mcps", "connecteurs"],
  skills: ["skill", "competences", "capacites"],
  variants: ["thinking", "effort", "reflexion"],
  login: ["auth", "account", "connexion", "connecter", "compte", "signin"],
  logout: ["deconnexion", "deconnecter", "signout", "disconnect"],
  settings: ["config", "configuration", "parametres", "prefs", "preferences", "options"],
  status: ["etat", "statut", "info", "infos"],
  update: ["upgrade", "maj", "mettre-a-jour", "actualiser"],
  restart: ["redemarrer", "relancer"],
  reload: ["recharger", "rafraichir"],
  themes: ["theme", "couleurs", "apparence"],
  help: ["aide", "aides", "commandes", "?"],
  rename: ["renommer", "titre"],
  find: ["rechercher", "chercher", "search"],
  fork: ["dupliquer", "cloner", "branche"],
  compact: ["compacter", "resumer"],
  undo: ["annuler", "retour"],
  redo: ["retablir", "refaire"],
  copy: ["copier"],
  export: ["exporter", "sauvegarder"],
  diff: ["changements", "modifications"],
  plugins: ["plugin", "extensions"],
  stats: ["statistiques", "metriques"],
  timeline: ["chronologie", "messages"],
  editor: ["editeur", "vim", "nano"],
  cd: ["dir", "dossier"],
  secret: ["secrets", "cle", "cles"],
  appareils: ["devices", "appareil", "dossiers", "racines"],
  execution: ["executions", "lieu", "sync"],
  may: ["assistante", "briefing"],
}

export function getSlashAliases(name: string, extra: readonly string[] = []): readonly string[] {
  const base = SLASH_COMMAND_ALIASES[name] ?? []
  if (extra.length === 0) return base
  return Array.from(new Set([...base, ...extra]))
}

export function isExitBareWord(input: string): boolean {
  return EXIT_BARE_SET.has(input.trim().toLowerCase())
}

export function isExitSlashInput(input: string): boolean {
  const normalized = input.trim().toLowerCase()
  if (normalized === ":q" || normalized === ":wq") return true
  if (!normalized.startsWith("/")) return false
  const cmd = normalized.slice(1)
  return EXIT_SLASH_SET.has(cmd)
}

export function isExitCommandInput(input: string): boolean {
  return isExitSlashInput(input) || isExitBareWord(input)
}
