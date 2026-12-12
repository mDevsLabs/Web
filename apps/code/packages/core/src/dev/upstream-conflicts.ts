/**
 * Analyse des conflits Git 3-voies et génération de prompts IA pour synchroniser
 * le dépôt amont vers le fork souverain mAI Code.
 */

export type ConflictStrategy = "ours" | "theirs" | "custom"

export interface ConflictHunk {
  readonly index: number
  readonly startLine: number
  readonly endLine: number
  readonly oursLabel: string
  readonly theirsLabel: string
  readonly ours: string
  readonly theirs: string
  readonly base?: string
}

export interface ConflictedFileDetail {
  readonly path: string
  readonly status: "conflicted" | "resolved"
  readonly ours: string
  readonly theirs: string
  readonly base: string
  readonly merged: string
  readonly hunks: readonly ConflictHunk[]
  readonly binary: boolean
}

export interface UpstreamMetadata {
  readonly upstreamRepo: string
  readonly tag: string
  readonly commit: string
  readonly mapping?: string
  readonly denylist?: string
}

export interface SavedCommand {
  readonly id: string
  readonly label: string
  readonly command: string
  readonly cwd?: string
  readonly pinned: boolean
  readonly updatedAt: string
}

export interface DevCommandRunResult {
  readonly id?: string
  readonly command: string
  readonly cwd: string
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
  readonly durationMs: number
  readonly timedOut: boolean
}

export interface DevUpstreamStatus {
  readonly repoDir: string
  readonly gitRoot: string
  readonly branch: string
  readonly upstreamRemote: string
  readonly upstreamRepo: string
  readonly upstreamBranch: string
  readonly upstreamTag?: string
  readonly upstreamCommit?: string
  readonly mergeInProgress: boolean
  readonly dirty: boolean
  readonly ahead: number
  readonly behind: number
  readonly conflicts: readonly ConflictedFileDetail[]
}

export interface UpstreamSyncResult {
  readonly ok: boolean
  readonly status: "clean" | "merged" | "conflicted" | "dry-run"
  readonly summary: string
  readonly state: DevUpstreamStatus
  readonly prompt: string
}

export const DEFAULT_UPSTREAM_REPO = "https://github.com/anomalyco/opencode"

/** Extrait tous les blocs de conflit (`<<<<<<<` ... `=======` ... `>>>>>>>`) d'un texte fusionné. */
export function parseConflictHunks(content: string): ConflictHunk[] {
  const lines = content.split(/\r?\n/)
  const hunks: ConflictHunk[] = []
  let index = 0

  for (let i = 0; i < lines.length; i += 1) {
    const startMatch = lines[i]?.match(/^<<<<<<<\s*(.*)$/)
    if (!startMatch) continue

    const startLine = i + 1
    const oursLabel = (startMatch[1] ?? "HEAD (mAI Code)").trim() || "HEAD (mAI Code)"
    const oursLines: string[] = []
    const baseLines: string[] = []
    const theirsLines: string[] = []
    let mode: "ours" | "base" | "theirs" = "ours"
    let hasBase = false
    let theirsLabel = "upstream"
    let closedAt = -1

    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j] ?? ""
      if (mode === "ours" && line.startsWith("|||||||")) {
        hasBase = true
        mode = "base"
        continue
      }
      if ((mode === "ours" || mode === "base") && /^=======\s*$/.test(line)) {
        mode = "theirs"
        continue
      }
      const endMatch = mode === "theirs" ? line.match(/^>>>>>>>\s*(.*)$/) : null
      if (endMatch) {
        theirsLabel = (endMatch[1] ?? "upstream").trim() || "upstream"
        closedAt = j
        break
      }
      if (mode === "ours") oursLines.push(line)
      else if (mode === "base") baseLines.push(line)
      else theirsLines.push(line)
    }

    if (closedAt === -1) break

    index += 1
    hunks.push({
      index,
      startLine,
      endLine: closedAt + 1,
      oursLabel,
      theirsLabel,
      ours: oursLines.join("\n"),
      theirs: theirsLines.join("\n"),
      ...(hasBase ? { base: baseLines.join("\n") } : {}),
    })
    i = closedAt
  }

  return hunks
}

/** Indique si un texte contient encore des marqueurs de conflit Git non résolus. */
export function hasConflictMarkers(content: string): boolean {
  return parseConflictHunks(content).length > 0
}

/** Résout un bloc ou un fichier complet selon la stratégie choisie (`ours`, `theirs`, ou contenu personnalisé). */
export function applyResolutionStrategy(input: {
  strategy: ConflictStrategy
  ours: string
  theirs: string
  merged: string
  customContent?: string
}): string {
  if (input.strategy === "ours") return input.ours
  if (input.strategy === "theirs") return input.theirs
  if (input.customContent === undefined) {
    throw new Error("Un contenu personnalisé est requis pour la stratégie custom.")
  }
  return input.customContent
}

/** Commandes développeur sauvegardées par défaut pour mAI Code. */
export function defaultSavedCommands(repoDir: string): SavedCommand[] {
  const now = new Date(0).toISOString()
  return [
    {
      id: "mai-dev-typecheck",
      label: "Vérifier TypeScript (apps/code)",
      command: "bun run typecheck",
      cwd: repoDir,
      pinned: true,
      updatedAt: now,
    },
    {
      id: "mai-dev-codemod-check",
      label: "Vérifier renommage mAI Code",
      command: "node ../../tools/mai-rename/codemod.mjs --dir . --check",
      cwd: repoDir,
      pinned: true,
      updatedAt: now,
    },
    {
      id: "mai-dev-ui-test",
      label: "Tester packages/ui",
      command: "bun test --cwd packages/ui src --only-failures",
      cwd: repoDir,
      pinned: false,
      updatedAt: now,
    },
    {
      id: "mai-dev-versions-check",
      label: "Vérifier versions monorepo",
      command: "pnpm exec tsx ../../scripts/admin-versions.ts --check",
      cwd: repoDir,
      pinned: false,
      updatedAt: now,
    },
  ]
}

/**
 * Construit un prompt de résolution de conflits Git ultra-précis pour mAI Code,
 * intégrant les invariants souverains, les blocs de diff en conflit et les vérifications.
 */
export function buildUpstreamConflictPrompt(input: {
  readonly repoDir: string
  readonly branch: string
  readonly upstreamRepo: string
  readonly targetRef: string
  readonly upstreamTag?: string
  readonly conflicts: readonly ConflictedFileDetail[]
  readonly savedCommands?: readonly SavedCommand[]
}): string {
  const activeConflicts = input.conflicts.filter((file) => file.status === "conflicted")
  const headerLines = [
    "# Résolution de conflits Git — Synchronisation upstream → mAI Code",
    "",
    `- **Dépôt** : \`${input.repoDir}\` (branche \`${input.branch}\`)`,
    `- **Amont (upstream)** : \`${input.upstreamRepo}\` → \`${input.targetRef}\`${input.upstreamTag ? ` (base actuelle : \`${input.upstreamTag}\`)` : ""}`,
    `- **Fichiers en conflit** : ${activeConflicts.length}`,
    "",
    "## Invariants obligatoires de mAI Code (à préserver absolument)",
    "1. **Identité et fournisseur souverain uniquement** : ne réintroduire aucune marque ni aucun fournisseur IA ou authentification tierce amont hors mAI.",
    "2. **Interface et CLI en français (`fr`)** : conserver toutes les traductions françaises (`packages/ui`, `packages/app`, `packages/gui-plugins`, `packages/cli`, `packages/tui`, `packages/desktop`) sans régression vers l’anglais.",
    "3. **Aucune version mobile dans `apps/code/packages/*`** : ignorer ou supprimer tout composant/vue/test `mobile` réintroduit par upstream dans `apps/code/packages/*`.",
    "4. **Espace de noms `@mdevs/mai-*` et logo `public/logo.png`** : préserver les paquets `@mdevs/mai-*`, les URLs `mDevsLabs/Web` / `mai-officiel.vercel.app` et la lecture dynamique de version depuis `apps/code/package.json`.",
    "5. **SQLite <= 3.39.4** : ne pas utiliser de fonctions SQL >= 3.44 (`concat`, `string_agg`, `jsonb`).",
    "6. **Zéro secret** : ne jamais écrire de jeton, clé ou `.env` suivi par Git.",
  ]

  if (activeConflicts.length === 0) {
    headerLines.push("", "## État", "Aucun conflit non résolu détecté pour le moment.")
    return headerLines.join("\n")
  }

  const fileSections = activeConflicts.map((file, idx) => {
    const hunksText =
      file.hunks.length > 0
        ? file.hunks
            .slice(0, 6)
            .map((hunk) =>
              [
                `#### Bloc #${hunk.index} (lignes ${hunk.startLine}–${hunk.endLine})`,
                "```diff",
                `--- ${file.path} (${hunk.oursLabel})`,
                `+++ ${file.path} (${hunk.theirsLabel})`,
                ...hunk.ours.split("\n").map((line) => `- ${line}`),
                ...hunk.theirs.split("\n").map((line) => `+ ${line}`),
                "```",
              ].join("\n"),
            )
            .join("\n\n")
        : file.binary
          ? "_Fichier binaire en conflit : vérifier manuellement ou exécuter le script de synchronisation d'assets._"
          : "_Marqueurs non standard détectés dans l'index Git ; inspecter le fichier complet._"

    const truncationNote =
      file.hunks.length > 6 ? `\n\n_… ${file.hunks.length - 6} bloc(s) supplémentaire(s) dans \`${file.path}\`._` : ""

    return [
      `### ${idx + 1}. \`${file.path}\` (${file.hunks.length} bloc${file.hunks.length > 1 ? "s" : ""})`,
      "",
      hunksText + truncationNote,
    ].join("\n")
  })

  const commandList = (input.savedCommands ?? [])
    .slice(0, 6)
    .map((cmd) => `- \`${cmd.command}\` — ${cmd.label}`)
    .join("\n")

  const footer = [
    "## Plan d’action attendu",
    "1. Pour chaque fichier listé ci-dessus, réconcilie les améliorations fonctionnelles d’`upstream` en conservant strictement les invariants `mAI Code`.",
    "2. Supprime tous les marqueurs de conflit (`<<<<<<<`, `=======`, `>>>>>>>`) puis indexe chaque fichier résolu avec `git add <fichier>`.",
    ...(commandList ? ["3. Exécute les vérifications suivantes avant de conclure :", commandList] : []),
  ]

  return [...headerLines, "", "## Conflits détectés", "", ...fileSections, "", ...footer].join("\n")
}
