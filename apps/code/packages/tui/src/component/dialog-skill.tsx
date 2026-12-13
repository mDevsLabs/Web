import { TextAttributes } from "@opentui/core"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { createResource, createMemo, createSignal, Match, onMount, Switch } from "solid-js"
import { DIALOG_LIST_INSET, useDialog } from "../ui/dialog"
import { useTheme } from "../context/theme"
import { errorMessage } from "../util/error"
import { useData } from "../context/data"
import { useClient } from "../context/client"
import { useToast } from "../ui/toast"
import { DialogIntegration } from "./dialog-integration"
import {
  createMaiExtensionsClient,
  type MaiPersonalSkillItem,
  type MaiSkillTemplateItem,
  type MaiSkillsSnapshot,
} from "../util/mai-extensions"
import type { LocationRef } from "@mdevs/mai-client"

const SKILL_TPL_PREFIX = "mai-skill-tpl:"
const SKILL_PERSONAL_PREFIX = "mai-skill-personal:"
const CONNECT_MAI_VALUE = "__mai_skills_connect__"
const RETRY_MAI_VALUE = "__mai_skills_retry__"

export type DialogSkillProps = {
  location?: LocationRef
  onSelect: (skill: string) => void
}

export function DialogSkill(props: DialogSkillProps) {
  const dialog = useDialog()
  const data = useData()
  const client = useClient()
  const toast = useToast()
  const theme = useTheme()
  const maiApi = createMaiExtensionsClient(client)
  dialog.setSize("large")

  const [loadError, setLoadError] = createSignal<unknown>()
  const [focused, setFocused] = createSignal<string | undefined>()
  const [busyKeys, setBusyKeys] = createSignal<ReadonlySet<string>>(new Set())
  const [maiSnapshot, setMaiSnapshot] = createSignal<MaiSkillsSnapshot | undefined>()
  const [maiUnauthenticated, setMaiUnauthenticated] = createSignal(false)
  const [maiError, setMaiError] = createSignal<string | undefined>()

  const [skills, { refetch: refetchLocalSkills }] = createResource(() =>
    Promise.resolve()
      .then(async () => {
        const current = data.location.skill.list(props.location)
        if (current) return current
        await data.location.skill.sync(props.location)
        return data.location.skill.list(props.location) ?? []
      })
      // Catch so the rejected resource never reaches the memo below: reading
      // skills() in an errored state re-throws and tears down the dialog.
      .catch((error) => {
        setLoadError(error)
        return undefined
      }),
  )

  const setBusy = (key: string, active: boolean) => {
    setBusyKeys((prev) => {
      const next = new Set(prev)
      if (active) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const syncLocalSkills = async () => {
    await data.location.skill.sync(props.location).catch(() => undefined)
    await refetchLocalSkills()
  }

  const refreshMaiSkills = async () => {
    if (!maiApi.canQuery()) return
    const res = await maiApi.fetchSkills()
    if (res.ok) {
      setMaiSnapshot(res.data)
      setMaiUnauthenticated(false)
      setMaiError(
        res.data.fallback
          ? (res.data.fallbackReason ?? "Catalogue local affiché (synchronisation distante indisponible).")
          : undefined,
      )
      return
    }
    setMaiUnauthenticated(res.unauthenticated)
    setMaiError(res.unauthenticated ? undefined : res.message)
    const catalog = await maiApi.fetchCatalog()
    if (catalog.ok && catalog.data.ok && catalog.data.skills) {
      setMaiSnapshot(catalog.data.skills)
      return
    }
    setMaiSnapshot(undefined)
  }

  onMount(() => {
    void refreshMaiSkills()
  })

  const openMaiConnect = () => {
    dialog.replace(() => <DialogIntegration onConnected={() => dialog.replace(() => <DialogSkill {...props} />)} />)
  }

  const toggleOrInstallTemplate = async (tpl: MaiSkillTemplateItem) => {
    if (maiUnauthenticated()) {
      openMaiConnect()
      return
    }
    const key = `${SKILL_TPL_PREFIX}${tpl.id}`
    if (busyKeys().has(key)) return
    setBusy(key, true)
    try {
      const res = tpl.installed
        ? await maiApi.updateSkillTemplate(tpl.installedSkillId ?? tpl.id, { isEnabled: !tpl.enabled })
        : await maiApi.installSkillTemplate(tpl.id)
      if (!res.ok) {
        if (res.unauthenticated) openMaiConnect()
        else toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      await syncLocalSkills()
      toast.show({
        variant: "success",
        message: tpl.installed
          ? `${tpl.name} ${!tpl.enabled ? "activé" : "désactivé"}`
          : `${tpl.name} installé et activé`,
      })
    } finally {
      setBusy(key, false)
    }
  }

  const removeTemplate = async (tpl: MaiSkillTemplateItem) => {
    if (!tpl.installed) return
    const key = `${SKILL_TPL_PREFIX}${tpl.id}`
    if (busyKeys().has(key)) return
    setBusy(key, true)
    try {
      const res = await maiApi.removeSkillTemplate(tpl.installedSkillId ?? tpl.id)
      if (!res.ok) {
        toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      await syncLocalSkills()
      toast.show({ variant: "info", message: `${tpl.name} désinstallé` })
    } finally {
      setBusy(key, false)
    }
  }

  const togglePersonalSkill = async (item: MaiPersonalSkillItem) => {
    const key = `${SKILL_PERSONAL_PREFIX}${item.id}`
    if (busyKeys().has(key)) return
    setBusy(key, true)
    try {
      const res = await maiApi.updatePersonalSkill(item.id, { isEnabled: !item.enabled })
      if (!res.ok) {
        toast.show({ variant: "error", message: res.message })
        return
      }
      setMaiSnapshot(res.data)
      await syncLocalSkills()
      toast.show({
        variant: "success",
        message: `${item.name} ${!item.enabled ? "activé" : "désactivé"}`,
      })
    } finally {
      setBusy(key, false)
    }
  }

  const showError = createMemo(() => Boolean(loadError()))

  const options = createMemo<DialogSelectOption<string>[]>(() => {
    if (showError()) return []
    const list = skills() ?? []
    const busy = busyKeys()
    const snap = maiSnapshot()
    const hasMaiSection = Boolean(snap?.templates.length || snap?.personal.length || maiUnauthenticated())
    const maxWidth = Math.max(0, ...list.map((s) => s.name.length))

    const activeOptions: DialogSelectOption<string>[] = list.map((skill) => ({
      title: skill.name.padEnd(maxWidth),
      description: skill.description?.replace(/\s+/g, " ").trim(),
      value: skill.id,
      ...(hasMaiSection ? { category: "Compétences actives" } : {}),
      onSelect: () => {
        props.onSelect(skill.id)
        dialog.clear()
      },
    }))

    const statusOptions: DialogSelectOption<string>[] = [
      ...(maiUnauthenticated() && maiApi.canQuery()
        ? [
            {
              value: CONNECT_MAI_VALUE,
              title: "Connecter votre compte mAI Web",
              category: "Modèles de compétences (mAI Web)",
              footer: "Connexion OTP",
              footerColor: theme.text.feedback.info.base,
              onSelect: openMaiConnect,
            } satisfies DialogSelectOption<string>,
          ]
        : []),
      ...(maiError()
        ? [
            {
              value: RETRY_MAI_VALUE,
              title: "Synchronisation distante indisponible",
              category: "Modèles de compétences (mAI Web)",
              footer: maiError(),
              footerColor: theme.text.feedback.warning.base,
              onSelect: () => void refreshMaiSkills(),
            } satisfies DialogSelectOption<string>,
          ]
        : []),
    ]

    if (!snap) return [...activeOptions, ...statusOptions]

    const personalOptions: DialogSelectOption<string>[] = snap.personal.map((item) => {
      const key = `${SKILL_PERSONAL_PREFIX}${item.id}`
      return {
        value: key,
        title: item.name,
        description: item.description,
        category: "Vos compétences mAI Web",
        footer: busy.has(key) ? "Synchronisation…" : item.enabled ? "Activé ✓" : "Désactivé ○",
        footerColor: item.enabled ? theme.text.feedback.success.base : theme.text.muted,
        onSelect: () => void togglePersonalSkill(item),
      }
    })

    const templateOptions: DialogSelectOption<string>[] = snap.templates.map((tpl) => {
      const key = `${SKILL_TPL_PREFIX}${tpl.id}`
      let footer = "Disponible"
      let footerColor = theme.text.muted
      if (busy.has(key)) {
        footer = "Synchronisation…"
      } else if (!tpl.tierAllowed) {
        footer = `Forfait ${tpl.minTier}`
      } else if (tpl.installed) {
        footer = tpl.enabled ? "Activé ✓" : "Désactivé ○"
        footerColor = tpl.enabled ? theme.text.feedback.success.base : theme.text.muted
      }
      return {
        value: key,
        title: `${tpl.name} (${tpl.categoryLabel})`,
        description: tpl.description,
        category: "Modèles de compétences (mAI Web)",
        footer,
        footerColor,
        onSelect: () => void toggleOrInstallTemplate(tpl),
      }
    })

    return [...activeOptions, ...statusOptions, ...personalOptions, ...templateOptions]
  })

  const focusedTemplate = createMemo(() => {
    const val = focused()
    if (!val?.startsWith(SKILL_TPL_PREFIX)) return undefined
    const id = val.slice(SKILL_TPL_PREFIX.length)
    return maiSnapshot()?.templates.find((tpl) => tpl.id === id)
  })

  return (
    <DialogSelect
      title="Compétences"
      options={options()}
      preserveSelection
      onMove={(option) => setFocused(option.value)}
      actions={[
        {
          title: "désinstaller",
          command: "dialog.mcp.remove",
          side: "right",
          hidden: !focusedTemplate()?.installed,
          onTrigger: () => {
            const tpl = focusedTemplate()
            if (tpl) void removeTemplate(tpl)
          },
        },
      ]}
      renderFilter={!showError() && !skills.loading}
      locked={showError() || skills.loading}
      emptyView={
        <Switch
          fallback={
            <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
              <text fg={theme.text.muted}>Aucune compétence disponible</text>
            </box>
          }
        >
          <Match when={showError()}>
            <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
              <text fg={theme.text.feedback.error.base} attributes={TextAttributes.BOLD}>
                Impossible de charger les compétences
              </text>
              <text fg={theme.text.muted}>{errorMessage(loadError())}</text>
              <text fg={theme.text.muted}>Fermez et rouvrez Compétences pour réessayer.</text>
            </box>
          </Match>
          <Match when={skills.loading}>
            <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
              <text fg={theme.text.muted}>Chargement des compétences…</text>
            </box>
          </Match>
        </Switch>
      }
      noMatchView={
        <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
          <text fg={theme.text.muted}>Aucune compétence trouvée</text>
        </box>
      }
    />
  )
}
