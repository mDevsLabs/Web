import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  MAI_CODE_SKILL_CATEGORIES,
  MAI_CODE_SKILL_TEMPLATES,
  type BundledSkillTemplateEntry,
} from "./catalog.generated.js"
import type { MaiApiResult, MaiSkillTemplateItem, MaiSkillsSnapshot } from "./sync.js"

const TIER_ORDER: Record<string, number> = {
  free: 0,
  gratuit: 0,
  plus: 1,
  pro: 2,
  max: 3,
}

function tierRank(tier: string | null | undefined): number {
  const key = (tier ?? "free").trim().toLowerCase()
  return TIER_ORDER[key] ?? 0
}

function yamlScalar(value: string): string {
  return JSON.stringify(value.replaceAll(/\r?\n/g, " ").trim())
}

/**
 * Résout le répertoire local des skills surveillé par `ConfigSkillPlugin`
 * (`~/.config/mai/skills` ou `$MAI_CODE_CONFIG_DIR/skills`).
 */
export function resolveMaiLocalSkillsDir(env: Record<string, string | undefined> = process.env): string {
  const explicitConfigDir = env.MAI_CODE_CONFIG_DIR?.trim()
  if (explicitConfigDir) {
    return path.join(path.resolve(explicitConfigDir), "skills")
  }
  const home = env.HOME?.trim() || os.homedir()
  const configHome = env.XDG_CONFIG_HOME?.trim() || path.join(home, ".config")
  return path.join(configHome, "mai", "skills")
}

export function findBundledSkillTemplate(query: string): BundledSkillTemplateEntry | undefined {
  const key = query.trim().toLowerCase()
  if (!key) return undefined
  return MAI_CODE_SKILL_TEMPLATES.find((tpl) => tpl.id.toLowerCase() === key || tpl.name.toLowerCase() === key)
}

export function formatLocalSkillMarkdown(tpl: BundledSkillTemplateEntry): string {
  const lines: string[] = [
    "---",
    `name: ${yamlScalar(tpl.id)}`,
    `description: ${yamlScalar(tpl.description || tpl.name)}`,
    "---",
    "",
    `# ${tpl.name}`,
    "",
  ]

  if (tpl.description) {
    lines.push(tpl.description.trim(), "")
  }

  lines.push("## Instructions", "", tpl.instructions.trim(), "")

  if (tpl.tools.length > 0) {
    lines.push("## Outils associés", "", tpl.tools.map((toolId) => `- \`${toolId}\``).join("\n"), "")
  }

  if (tpl.parameters.length > 0) {
    lines.push("## Paramètres", "")
    for (const p of tpl.parameters) {
      const req = p.required ? " (requis)" : ""
      const desc = p.description ? ` — ${p.description}` : ""
      const def = p.defaultValue ? ` (défaut : \`${p.defaultValue}\`)` : ""
      lines.push(`- \`${p.name}\`${req}${desc}${def}`)
    }
    lines.push("")
  }

  return lines.join("\n")
}

export type LocalInstalledSkillState = {
  readonly enabled: boolean
  readonly directory: string
  readonly filePath: string
}

export function readLocalInstalledSkillTemplates(options?: {
  readonly env?: Record<string, string | undefined>
}): Map<string, LocalInstalledSkillState> {
  const dir = resolveMaiLocalSkillsDir(options?.env)
  const installed = new Map<string, LocalInstalledSkillState>()
  if (!fs.existsSync(dir)) return installed

  for (const tpl of MAI_CODE_SKILL_TEMPLATES) {
    const skillDir = path.join(dir, tpl.id)
    const activeFile = path.join(skillDir, "SKILL.md")
    const disabledFile = path.join(skillDir, "SKILL.md.disabled")
    if (fs.existsSync(activeFile)) {
      installed.set(tpl.id, { enabled: true, directory: skillDir, filePath: activeFile })
    } else if (fs.existsSync(disabledFile)) {
      installed.set(tpl.id, { enabled: false, directory: skillDir, filePath: disabledFile })
    }
  }
  return installed
}

export function mergeSkillsSnapshotWithLocal(
  snapshot: MaiSkillsSnapshot,
  options?: { readonly env?: Record<string, string | undefined> },
): MaiSkillsSnapshot {
  const localStates = readLocalInstalledSkillTemplates(options)
  if (localStates.size === 0) return snapshot

  return {
    ...snapshot,
    templates: snapshot.templates.map((tpl) => {
      if (tpl.installed) return tpl
      const local = localStates.get(tpl.id)
      if (!local) return tpl
      return {
        ...tpl,
        enabled: local.enabled,
        installed: true,
        installedSkillId: tpl.id,
      }
    }),
  }
}

export function installLocalSkillTemplate(
  query: string,
  options?: {
    readonly tier?: string | null
    readonly env?: Record<string, string | undefined>
    readonly fallbackSnapshot?: MaiSkillsSnapshot
  },
): MaiApiResult<
  MaiSkillsSnapshot & {
    readonly alreadyInstalled: boolean
    readonly installedSkillId: string
    readonly localFallback: true
    readonly message: string
    readonly template: MaiSkillTemplateItem | null
  }
> {
  const tpl = findBundledSkillTemplate(query)
  if (!tpl) {
    return {
      ok: false,
      status: 404,
      error: `Modèle de skill introuvable : « ${query} ».`,
    }
  }

  if (options?.tier && tierRank(options.tier) < tierRank(tpl.minTier)) {
    return {
      ok: false,
      status: 403,
      error: `Ce modèle de skill nécessite le forfait ${tpl.minTier}.`,
    }
  }

  const skillsDir = resolveMaiLocalSkillsDir(options?.env)
  const targetDir = path.join(skillsDir, tpl.id)
  const activeFile = path.join(targetDir, "SKILL.md")
  const disabledFile = path.join(targetDir, "SKILL.md.disabled")
  const wasAlreadyActive = fs.existsSync(activeFile)

  fs.mkdirSync(targetDir, { recursive: true })
  if (fs.existsSync(disabledFile)) {
    fs.rmSync(disabledFile, { force: true })
  }
  fs.writeFileSync(activeFile, formatLocalSkillMarkdown(tpl), "utf8")

  const base = options?.fallbackSnapshot ?? createBaseSnapshot(options?.tier)
  const merged = mergeSkillsSnapshotWithLocal(base, options)
  const templateItem = merged.templates.find((item) => item.id === tpl.id) ?? null

  return {
    ok: true,
    status: 200,
    data: {
      ...merged,
      alreadyInstalled: wasAlreadyActive,
      installedSkillId: tpl.id,
      localFallback: true,
      message: wasAlreadyActive
        ? `Le skill local « ${tpl.name} » était déjà installé et activé.`
        : `Skill « ${tpl.name} » installé localement (${activeFile}).`,
      template: templateItem,
    },
  }
}

export function updateLocalSkillTemplate(
  idOrName: string,
  isEnabled: boolean,
  options?: {
    readonly tier?: string | null
    readonly env?: Record<string, string | undefined>
    readonly fallbackSnapshot?: MaiSkillsSnapshot
  },
): MaiApiResult<MaiSkillsSnapshot & { readonly localFallback: true; readonly template?: MaiSkillTemplateItem | null }> {
  const tpl = findBundledSkillTemplate(idOrName)
  if (!tpl) {
    return { ok: false, status: 404, error: "Modèle de skill introuvable." }
  }

  const skillsDir = resolveMaiLocalSkillsDir(options?.env)
  const targetDir = path.join(skillsDir, tpl.id)
  const activeFile = path.join(targetDir, "SKILL.md")
  const disabledFile = path.join(targetDir, "SKILL.md.disabled")

  if (!fs.existsSync(activeFile) && !fs.existsSync(disabledFile)) {
    if (!isEnabled) {
      return { ok: false, status: 404, error: "Skill introuvable ou non installé localement." }
    }
    return installLocalSkillTemplate(tpl.id, options)
  }

  if (isEnabled) {
    if (fs.existsSync(disabledFile)) {
      fs.renameSync(disabledFile, activeFile)
    } else if (!fs.existsSync(activeFile)) {
      fs.writeFileSync(activeFile, formatLocalSkillMarkdown(tpl), "utf8")
    }
  } else if (fs.existsSync(activeFile)) {
    fs.renameSync(activeFile, disabledFile)
  }

  const base = options?.fallbackSnapshot ?? createBaseSnapshot(options?.tier)
  const merged = mergeSkillsSnapshotWithLocal(base, options)
  return {
    ok: true,
    status: 200,
    data: {
      ...merged,
      localFallback: true,
      template: merged.templates.find((item) => item.id === tpl.id) ?? null,
    },
  }
}

export function removeLocalSkillTemplate(
  idOrName: string,
  options?: {
    readonly tier?: string | null
    readonly env?: Record<string, string | undefined>
    readonly fallbackSnapshot?: MaiSkillsSnapshot
  },
): MaiApiResult<MaiSkillsSnapshot & { readonly localFallback: true; readonly removed: boolean }> {
  const tpl = findBundledSkillTemplate(idOrName)
  if (!tpl) {
    return { ok: false, status: 404, error: "Modèle de skill introuvable." }
  }

  const skillsDir = resolveMaiLocalSkillsDir(options?.env)
  const targetDir = path.join(skillsDir, tpl.id)
  const existed =
    fs.existsSync(path.join(targetDir, "SKILL.md")) || fs.existsSync(path.join(targetDir, "SKILL.md.disabled"))
  if (existed) {
    fs.rmSync(targetDir, { recursive: true, force: true })
  }

  const base = options?.fallbackSnapshot ?? createBaseSnapshot(options?.tier)
  const merged = mergeSkillsSnapshotWithLocal(base, options)
  return {
    ok: true,
    status: 200,
    data: {
      ...merged,
      localFallback: true,
      removed: existed,
    },
  }
}

function createBaseSnapshot(tier?: string | null): MaiSkillsSnapshot {
  const userRank = tierRank(tier)
  return {
    categories: MAI_CODE_SKILL_CATEGORIES,
    personal: [],
    templates: MAI_CODE_SKILL_TEMPLATES.map((tpl) => ({
      author: tpl.author,
      category: tpl.category,
      categoryLabel: tpl.categoryLabel,
      color: tpl.color,
      description: tpl.description,
      enabled: false,
      icon: tpl.icon,
      id: tpl.id,
      installed: false,
      installedSkillId: null,
      instructions: tpl.instructions,
      mcpServerNames: tpl.mcpServerNames,
      minTier: tpl.minTier,
      name: tpl.name,
      parameters: tpl.parameters,
      pluginIds: tpl.pluginIds,
      strictMcp: tpl.strictMcp,
      tags: tpl.tags,
      tierAllowed: userRank >= tierRank(tpl.minTier),
      tools: tpl.tools,
    })),
  }
}
