import { EOL } from "node:os"
import {
  buildFallbackSkillsSnapshot,
  deleteMaiPersonalSkill,
  fetchMaiSkills,
  isMaiCodeLocalDevEnv,
  type MaiPersonalSkillItem,
  type MaiSkillsSnapshot,
  type MaiSkillTemplateItem,
  readLocalInstalledSkillTemplates,
  removeLocalSkillTemplate,
  uninstallMaiSkillTemplate,
  updateLocalSkillTemplate,
  updateMaiPersonalSkill,
  updateMaiSkillTemplate,
} from "@mdevs/mai-auth"
import { Effect } from "effect"
import {
  requireMaiCliSession,
  resolveOptionalMaiCliSession,
  syncAfterMaiCliMutation,
  unwrapMaiApi,
} from "../auth/mai-extensions"

function normalizeKey(value: string): string {
  return value.trim().toLowerCase()
}

export function resolveSkillTemplateMatch(
  snapshot: MaiSkillsSnapshot,
  query: string,
): MaiSkillTemplateItem | undefined {
  const key = normalizeKey(query)
  if (!key) return undefined
  return snapshot.templates.find(
    (item) =>
      normalizeKey(item.id) === key ||
      normalizeKey(item.name) === key ||
      (item.installedSkillId ? normalizeKey(item.installedSkillId) === key : false),
  )
}

export function resolvePersonalSkillMatch(
  snapshot: MaiSkillsSnapshot,
  query: string,
): MaiPersonalSkillItem | undefined {
  const key = normalizeKey(query)
  if (!key) return undefined
  return snapshot.personal.find((item) => normalizeKey(item.id) === key || normalizeKey(item.name) === key)
}

export function formatSkillTemplatesTable(templates: readonly MaiSkillTemplateItem[]): string {
  if (templates.length === 0) return "Aucun template de skill disponible."
  return templates
    .map((tpl) => {
      const status = tpl.installed ? (tpl.enabled ? "[installé · activé]" : "[installé · désactivé]") : "[disponible]"
      const tier = tpl.minTier !== "free" ? ` (${tpl.minTier.toUpperCase()}+)` : ""
      return `${tpl.id.padEnd(28)} ${tpl.name} ${status}${tier} — ${tpl.categoryLabel}`
    })
    .join(EOL)
}

export function formatSkillsSummary(snapshot: MaiSkillsSnapshot): string {
  const installedTemplates = snapshot.templates.filter((tpl) => tpl.installed)
  const lines: string[] = []

  if (installedTemplates.length > 0) {
    lines.push("Templates de skills installés (mAI Web) :")
    for (const tpl of installedTemplates) {
      lines.push(`  - ${tpl.id} (${tpl.name}) : ${tpl.enabled ? "activé" : "désactivé"}`)
    }
  }

  if (snapshot.personal.length > 0) {
    lines.push("Skills personnels (mAI Web) :")
    for (const skill of snapshot.personal) {
      lines.push(`  - ${skill.id} (${skill.name}) : ${skill.enabled ? "activé" : "désactivé"}`)
    }
  }

  if (lines.length === 0) {
    return "Aucun skill mAI Web installé. Exécutez « mai skill templates » pour découvrir le catalogue."
  }

  return lines.join(EOL)
}

export const mutateMaiSkillCli = Effect.fn("cli.skill.mutate")(function* (input: {
  readonly query: string
  readonly mode: "enable" | "disable" | "remove"
  readonly personalOnly?: boolean
}) {
  const resolved = resolveOptionalMaiCliSession()
  if (!resolved) {
    if (!isMaiCodeLocalDevEnv()) {
      yield* requireMaiCliSession()
    }
    const snap = buildFallbackSkillsSnapshot()
    const tpl = input.personalOnly ? undefined : resolveSkillTemplateMatch(snap, input.query)
    if (!tpl || !tpl.installed) {
      return yield* Effect.fail(
        new Error(`Skill local introuvable ou non installé : « ${input.query} ». Exécutez « mai skill list ».`),
      )
    }
    if (input.mode === "remove") {
      const localRes = removeLocalSkillTemplate(tpl.id)
      if (!localRes.ok) return yield* Effect.fail(new Error(localRes.error))
      process.stdout.write(`Template de skill « ${tpl.name} » désinstallé localement.${EOL}`)
      return
    }
    const isEnabled = input.mode === "enable"
    const localRes = updateLocalSkillTemplate(tpl.id, isEnabled)
    if (!localRes.ok) return yield* Effect.fail(new Error(localRes.error))
    process.stdout.write(`Template de skill « ${tpl.name} » ${isEnabled ? "activé" : "désactivé"} localement.${EOL}`)
    return
  }

  const { session } = resolved
  const snap = yield* Effect.promise(() => fetchMaiSkills(session.token)).pipe(
    Effect.flatMap((res) => unwrapMaiApi(res, session)),
  )

  const tpl = input.personalOnly ? undefined : resolveSkillTemplateMatch(snap, input.query)
  if (tpl) {
    if (!tpl.installed) {
      return yield* Effect.fail(
        new Error(
          `Le template de skill « ${tpl.name} » n’est pas encore installé. Exécutez « mai skill install ${tpl.id} ».`,
        ),
      )
    }
    if (input.mode === "remove") {
      const remoteRes = yield* Effect.promise(() => uninstallMaiSkillTemplate(session.token, tpl.id))
      if (!remoteRes.ok && (remoteRes.status >= 500 || remoteRes.status === 404)) {
        const localRes = removeLocalSkillTemplate(tpl.id, { tier: session.tier })
        if (localRes.ok) {
          process.stdout.write(`Template de skill « ${tpl.name} » désinstallé localement.${EOL}`)
          return
        }
      }
      yield* unwrapMaiApi(remoteRes, session)
      if (readLocalInstalledSkillTemplates().has(tpl.id)) {
        removeLocalSkillTemplate(tpl.id, { tier: session.tier })
      }
      yield* syncAfterMaiCliMutation(session.token)
      process.stdout.write(`Template de skill « ${tpl.name} » désinstallé.${EOL}`)
      return
    }
    const isEnabled = input.mode === "enable"
    const remoteRes = yield* Effect.promise(() => updateMaiSkillTemplate(session.token, tpl.id, { isEnabled }))
    if (!remoteRes.ok && (remoteRes.status >= 500 || remoteRes.status === 404)) {
      const localRes = updateLocalSkillTemplate(tpl.id, isEnabled, { tier: session.tier })
      if (localRes.ok) {
        process.stdout.write(
          `Template de skill « ${tpl.name} » ${isEnabled ? "activé" : "désactivé"} localement.${EOL}`,
        )
        return
      }
    }
    yield* unwrapMaiApi(remoteRes, session)
    if (readLocalInstalledSkillTemplates().has(tpl.id)) {
      updateLocalSkillTemplate(tpl.id, isEnabled, { tier: session.tier })
    }
    yield* syncAfterMaiCliMutation(session.token)
    process.stdout.write(`Template de skill « ${tpl.name} » ${isEnabled ? "activé" : "désactivé"}.${EOL}`)
    return
  }

  const personal = resolvePersonalSkillMatch(snap, input.query)
  if (!personal) {
    return yield* Effect.fail(
      new Error(
        `Skill mAI Web introuvable : « ${input.query} ». Vérifiez « mai skill list » ou « mai skill templates ».`,
      ),
    )
  }

  if (input.mode === "remove") {
    yield* Effect.promise(() => deleteMaiPersonalSkill(session.token, personal.id)).pipe(
      Effect.flatMap((res) => unwrapMaiApi(res, session)),
    )
    yield* syncAfterMaiCliMutation(session.token)
    process.stdout.write(`Skill personnel « ${personal.name} » supprimé.${EOL}`)
    return
  }

  const isEnabled = input.mode === "enable"
  yield* Effect.promise(() => updateMaiPersonalSkill(session.token, personal.id, { isEnabled })).pipe(
    Effect.flatMap((res) => unwrapMaiApi(res, session)),
  )
  yield* syncAfterMaiCliMutation(session.token)
  process.stdout.write(`Skill personnel « ${personal.name} » ${isEnabled ? "activé" : "désactivé"}.${EOL}`)
})
