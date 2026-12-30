import path from "node:path"

/**
 * Catégories d'actions protégées non désactivables (SEC-12, invariant §3.3).
 *
 * Suppression, paiement, envoi externe et changement de permissions/sécurité
 * exigent TOUJOURS une approbation humaine explicite à chaque occurrence :
 * - jamais auto-approuvées par `--auto`, `--yolo`, `--dangerously-skip-permissions`
 * - jamais auto-approuvées par « toujours » (`save`)
 * - non contournables par des wrappers shell (`bash -c`, `sh -c`, `env`, `sudo`, etc.)
 */

export type ProtectedCategory = "suppression" | "paiement" | "envoi_externe" | "permissions_securite"

const PROTECTED_LABELS: Readonly<Record<ProtectedCategory, string>> = {
  suppression: "suppression de fichiers, données ou comptes",
  paiement: "paiement ou transaction financière",
  envoi_externe: "envoi externe (message, e-mail, publication)",
  permissions_securite: "modification de permissions ou de sécurité",
}

/** Interpréteurs / programmes génériques interdits en sauvegarde « toujours » (SEC-12). */
const GENERIC_UNSAFE_ALWAYS_PROGRAMS = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "fish",
  "ksh",
  "csh",
  "cmd",
  "cmd.exe",
  "powershell",
  "pwsh",
  "env",
  "sudo",
  "su",
  "node",
  "bun",
  "deno",
  "python",
  "python3",
  "ruby",
  "perl",
  "php",
  "awk",
  "sed",
  "find",
  "xargs",
  "cat",
  "tee",
  "dd",
  "eval",
  "exec",
  "source",
  "curl",
  "wget",
  "nc",
  "netcat",
  "socat",
])

/** Extrait la commande effective en déballant les wrappers courants (`env`, `sudo`, `bash -c`, `sh -c`, etc.). */
export function unwrapShellCommand(command: string): string {
  let current = command.trim()
  for (let i = 0; i < 6; i++) {
    const envMatch = /^(?:env\s+(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+|-[A-Za-z]+\s+)*)(.+)$/i.exec(current)
    if (envMatch?.[1]) {
      current = envMatch[1].trim()
      continue
    }
    const sudoMatch = /^(?:sudo|doas|nohup|nice|timeout\s+\S+)\s+(?:-[A-Za-z]+(?:\s+\S+)?\s+)*(.+)$/i.exec(current)
    if (sudoMatch?.[1]) {
      current = sudoMatch[1].trim()
      continue
    }
    const shellExecMatch =
      /^(?:(?:\/[\w/.-]+\/)?(?:sh|bash|zsh|dash|ksh)|cmd(?:\.exe)?|powershell(?:\.exe)?|pwsh)\s+(?:-\w+\s+)*(?:-c|-lc|\/c|-command)\s+(['"])([\s\S]+)\1$/i.exec(
        current,
      )
    if (shellExecMatch?.[2]) {
      current = shellExecMatch[2].trim()
      continue
    }
    break
  }
  return current
}

const DELETION_ACTION_RE = /(?:^|[._:-])(delete|remove|erase|purge|destroy|unlink|drop|wipe|trash|rmdir)(?:$|[._:-])/i
const PAYMENT_ACTION_RE =
  /(?:^|[._:-])(pay|payment|charge|refund|invoice|checkout|purchase|buy|transfer|billing|stripe|payout)(?:$|[._:-])/i
const EXTERNAL_SEND_ACTION_RE =
  /(?:^|[._:-])(send|email|mail|post|publish|tweet|message|sms|notify|broadcast|webhook|share|invite)(?:$|[._:-])/i
const PERM_SECURITY_ACTION_RE =
  /(?:^|[._:-])(chmod|chown|chgrp|sudo|grant|revoke|permission|acl|role|policy|trust|security|key|secret|token|password)(?:$|[._:-])/i

const SHELL_DELETION_RE =
  /(?:^|[;&|]\s*)(?:rm|rmdir|unlink|shred|srm)\b|\bfind\b.*\s-delete\b|\bgit\s+(?:clean\s+-[a-z]*f|branch\s+-D|reset\s+--hard|push\s+.*--force)\b|\b(?:drop\s+(?:table|database|schema)|truncate\s+table|delete\s+from)\b|\bremove-item\b|\bdel\s+\//i
const SHELL_PAYMENT_RE =
  /\b(?:stripe\s+(?:charges|payment_intents|refunds|payouts|transfers)\s+create|paypal|checkout|billing)\b/i
const SHELL_EXTERNAL_SEND_RE =
  /\b(?:sendmail|mailx|mutt|msmtp|curl\b.*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data|-d\b|-F\b)|gh\s+(?:pr\s+(?:create|merge|comment)|issue\s+(?:create|comment)|release\s+create)|git\s+push|npm\s+publish|bun\s+publish|pnpm\s+publish|twine\s+upload)\b/i
const SHELL_PERM_SECURITY_RE =
  /(?:^|[;&|]\s*)(?:chmod|chown|chgrp|setfacl|icacls|visudo|usermod|groupmod|passwd|ufw|iptables|nft|pfctl|security\s+add-trusted-cert)\b|\bgit\s+config\b.*\b(?:core\.hooksPath|core\.sshCommand|credential\.helper)\b/i

/**
 * Détecte si une demande d'autorisation appartient à l'une des 4 catégories
 * protégées exigeant une validation humaine explicite à chaque occurrence.
 */
export function classifyProtectedAction(action: string, resources: readonly string[]): ProtectedCategory | undefined {
  const normalizedAction = action.toLowerCase()
  if (normalizedAction === "shell" || normalizedAction === "bash") {
    for (const raw of resources) {
      const effective = unwrapShellCommand(raw)
      if (SHELL_DELETION_RE.test(effective)) return "suppression"
      if (SHELL_PAYMENT_RE.test(effective)) return "paiement"
      if (SHELL_EXTERNAL_SEND_RE.test(effective)) return "envoi_externe"
      if (SHELL_PERM_SECURITY_RE.test(effective)) return "permissions_securite"
    }
    return undefined
  }
  if (DELETION_ACTION_RE.test(normalizedAction)) return "suppression"
  if (PAYMENT_ACTION_RE.test(normalizedAction)) return "paiement"
  if (EXTERNAL_SEND_ACTION_RE.test(normalizedAction)) return "envoi_externe"
  if (PERM_SECURITY_ACTION_RE.test(normalizedAction)) return "permissions_securite"
  return undefined
}

export function protectedCategoryLabel(category: ProtectedCategory): string {
  return PROTECTED_LABELS[category]
}

/**
 * Indique si une ressource est autorisée à être mémorisée par « toujours ».
 * Refuse les jokers larges (`*`), les interpréteurs génériques (`node *`, `cat *`, etc.)
 * et les fichiers sensibles (`.env`, `.ssh`, clés, etc.).
 */
export function isSafeToSaveAlways(action: string, resource: string): boolean {
  const trimmed = resource.trim()
  if (!trimmed || trimmed === "*" || trimmed === "**" || trimmed === "* *") return false
  if (classifyProtectedAction(action, [trimmed]) !== undefined) return false

  const lowerAction = action.toLowerCase()
  if (lowerAction === "shell" || lowerAction === "bash") {
    const effective = unwrapShellCommand(trimmed)
    const firstToken = effective.split(/\s+/)[0] ?? ""
    const program = path.basename(firstToken).toLowerCase()
    if (!program || GENERIC_UNSAFE_ALWAYS_PROGRAMS.has(program)) return false
    // Un préfixe joker court (`foo *`) reste refusé s'il autorise n'importe quel argument dangereux.
    if (trimmed.endsWith("*") && effective.split(/\s+/).length <= 2) return false
  }

  if (lowerAction === "read" || lowerAction === "edit" || lowerAction === "external_directory") {
    if (isSensitiveWorkspaceFilePath(trimmed)) return false
  }
  return true
}

/**
 * Détermine si un chemin correspond à un fichier/dossier sensible devant
 * toujours déclencher une demande explicite (SEC-12, SEC-46).
 */
export function isSensitiveWorkspaceFilePath(targetPath: string): boolean {
  const normalized = targetPath.replaceAll("\\", "/").toLowerCase()
  const base = path.posix.basename(normalized)
  if (base === ".env" || base.startsWith(".env.")) {
    if (base === ".env.example" || base === ".env.sample" || base === ".env.template") return false
    return true
  }
  if (
    base === "id_rsa" ||
    base === "id_ed25519" ||
    base === "id_ecdsa" ||
    base === "id_dsa" ||
    base === "id_xmss" ||
    base === ".netrc" ||
    base === ".npmrc" ||
    base === ".pypirc" ||
    base === "credentials" ||
    base === "credentials.json" ||
    base === "service-account.json" ||
    base === "secrets.json" ||
    base === "secrets.yaml" ||
    base === "secrets.yml" ||
    base === "session.json" ||
    base === "auth.json" ||
    base === "trusted-workspaces.json" ||
    base.endsWith(".pem") ||
    base.endsWith(".key") ||
    base.endsWith(".p12") ||
    base.endsWith(".pfx") ||
    base.endsWith(".keystore") ||
    base.endsWith(".jks")
  ) {
    return true
  }
  return (
    normalized.includes("/.ssh/") ||
    normalized.includes("/.gnupg/") ||
    normalized.includes("/.aws/") ||
    normalized.includes("/.kube/") ||
    normalized.includes("/.config/gcloud/") ||
    normalized.endsWith("/.ssh") ||
    normalized.endsWith("/.gnupg") ||
    normalized.endsWith("/.aws")
  )
}
