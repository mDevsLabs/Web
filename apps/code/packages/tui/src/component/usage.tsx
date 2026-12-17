import type { ModelInfo, SessionMessageAssistant } from "@mdevs/mai-client"
import { TokenUsage } from "@mdevs/mai-schema/token-usage"
import { TextAttributes } from "@opentui/core"
import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { Keymap } from "../context/keymap"
import { useLocal } from "../context/local"
import { useLocation } from "../context/location"
import { useRoute } from "../context/route"
import { useTheme } from "../context/theme"
import { Locale } from "../util/locale"
import { SplitBorder } from "../ui/border"
import { Link } from "../ui/link"
import { DIALOG_LIST_INSET, DialogHeader, DialogLayout, useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { formatProgressCells, ProgressBar } from "./progress-bar"
import {
  formatDollars,
  formatReset,
  limitScope,
  modelUsage,
  goLimitLink,
  goLimitName,
  refusalReset,
  retryReset,
  servedByConsole,
  usageLevel,
  type ModelUsage,
} from "../util/usage-limits"

/**
 * The MaiCode Console limits on this location's models. Limits load once; `refresh` reloads them, since spend moves
 * with every request, and keeps showing the ones already loaded meanwhile.
 */
export function useUsageLimits() {
  const data = useData()
  const location = useLocation()
  const ref = () => location.ref ?? data.location.default()
  const providers = createMemo(() => new Map((data.location.provider.list(ref()) ?? []).map((item) => [item.id, item])))
  const info = () => data.location.usage.limits(ref())
  const usage = (model: ModelInfo) => {
    const value = info()
    return value ? modelUsage(value, model, providers().get(model.providerID)) : undefined
  }
  return {
    /** Undefined until loaded, and null when the location isn't signed in to MaiCode Console. */
    info,
    load: (refresh = false) => {
      if (refresh) data.location.usage.invalidate(ref())
      void data.location.usage.sync(ref()).catch(() => undefined)
    },
    models: () => data.location.model.list(ref()) ?? [],
    usage,
    /** The workspace's Go allowance, shown at the top of `/usage`. */
    go: () => info()?.go,
    served: (providerID: string) => servedByConsole(providers().get(providerID)),
    /** A paid model MaiCode Console serves without any limit on it. */
    unlimited: (model: ModelInfo) =>
      Boolean(info()) &&
      servedByConsole(providers().get(model.providerID)) &&
      !model.cost.every((cost) => cost.input === 0) &&
      usage(model) === undefined,
  }
}

/** How a model's limits read where they are short on space: nothing while there's plenty left. */
export function limitLabel(usage: ModelUsage | undefined, model: ModelInfo) {
  if (!usage) return undefined
  const level = usageLevel(usage, model)
  if (level === "plenty") return undefined
  if (level === "reached") return { text: "Limite atteinte", danger: true }
  return { text: `${formatDollars(usage.left)} restants`, danger: level === "out" }
}

/** `/usage` : affiche l'utilisation réelle de l'IA (compte mAI, session locale et limites éventuelles). */
export function DialogUsage() {
  const limits = useUsageLimits()
  const data = useData()
  const client = useClient()
  const route = useRoute()
  const dialog = useDialog()
  const theme = useTheme().surface("dialog")
  onMount(() => limits.load(true))
  const [recentStats] = createResource(async () => {
    try {
      return await client.api.experimental.session.stats({
        from: Date.now() - 30 * 86_400_000,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        tools: "none",
      })
    } catch {
      return undefined
    }
  })

  const key = (model: ModelInfo) => `${model.providerID}/${model.id}`
  const rows = createMemo(() =>
    limits
      .models()
      .flatMap((model) => {
        const usage = limits.usage(model)
        return usage ? [{ model, usage, level: usageLevel(usage, model) }] : []
      })
      .toSorted((a, b) => a.model.name.localeCompare(b.model.name)),
  )
  const go = createMemo(() => {
    const value = limits.go()
    if (!value) return []
    return GO_WINDOWS.map(([window, title]) => ({ title, value: `go:${window}`, meter: value[window] }))
  })
  const mai = createMemo(() => limits.info()?.mai)
  const sessionID = createMemo(() => (route.data.type === "session" ? route.data.sessionID : undefined))
  const sessionUsage = createMemo(() => {
    const id = sessionID()
    if (!id) return undefined
    const messages = data.session.message.list(id)
    const modelMap = new Map(limits.models().map((item) => [`${item.providerID}/${item.id}`, item.name]))
    const byModel = new Map<
      string,
      { name: string; turns: number; input: number; output: number; reasoning: number; total: number }
    >()
    let input = 0
    let output = 0
    let reasoning = 0
    let cache = 0
    let cost = 0
    for (const message of messages) {
      if (message.type !== "assistant" || !message.tokens) continue
      const tokens = message.tokens
      const total = TokenUsage.total(tokens)
      if (total <= 0) continue
      input += tokens.input
      output += tokens.output
      reasoning += tokens.reasoning
      cache += tokens.cache.read + tokens.cache.write
      cost += message.cost ?? 0
      const modelKey = `${message.model.providerID}/${message.model.id}`
      const name = modelMap.get(modelKey) ?? message.model.id
      const existing = byModel.get(modelKey)
      if (existing) {
        existing.turns += 1
        existing.input += tokens.input
        existing.output += tokens.output
        existing.reasoning += tokens.reasoning
        existing.total += total
      } else {
        byModel.set(modelKey, {
          name,
          turns: 1,
          input: tokens.input,
          output: tokens.output,
          reasoning: tokens.reasoning,
          total,
        })
      }
    }
    const total = input + output + reasoning + cache
    if (total <= 0) return undefined
    return {
      total,
      input,
      output,
      reasoning,
      cache,
      cost,
      models: [...byModel.values()].toSorted((a, b) => b.total - a.total),
    }
  })
  const localUsageOptions = createMemo(() => {
    const options: Array<{
      title: string
      value: string
      category: string
      description?: string
      footer?: string
      footerColor?: typeof theme.text.feedback.error.base | undefined
    }> = []
    const session = sessionUsage()
    if (session) {
      const parts = [
        `${Locale.number(session.input)} ent.`,
        `${Locale.number(session.output)} sort.`,
        ...(session.reasoning > 0 ? [`${Locale.number(session.reasoning)} rais.`] : []),
        ...(session.cost > 0 ? [formatDollars(session.cost)] : []),
      ]
      options.push({
        title: "Session en cours",
        value: "session:total",
        category: "Utilisation IA (session)",
        description: parts.join(" · "),
        footer: `${Locale.number(session.total)} jetons`,
      })
      for (const item of session.models) {
        options.push({
          title: item.name,
          value: `session:model:${item.name}`,
          category: "Utilisation IA (session)",
          description: `${item.turns} tour${item.turns > 1 ? "s" : ""} · ${Locale.number(item.input)} ent. · ${Locale.number(item.output)} sort.`,
          footer: `${Locale.number(item.total)} jetons`,
        })
      }
    }
    const recent = recentStats()
    if (recent && (recent.sessions > 0 || TokenUsage.total(recent.tokens) > 0)) {
      options.push({
        title: "Activité récente (30 j)",
        value: "stats:recent",
        category: "Historique IA",
        description: `${recent.sessions} session${recent.sessions > 1 ? "s" : ""} · ${recent.activeDays} j actif${recent.activeDays > 1 ? "s" : ""}`,
        footer: `${Locale.number(TokenUsage.total(recent.tokens))} jetons`,
      })
    }
    return options
  })
  const maiOptions = createMemo(() => {
    const account = mai()
    if (!account) return []
    const pct = (v: number) => Math.min(100, Math.max(0, Math.round(v)))
    const tierName = (() => {
      switch (account.tier.trim().toLowerCase()) {
        case "max":
          return "Max"
        case "pro":
          return "Pro"
        case "plus":
          return "Plus"
        default:
          return "Free"
      }
    })()
    const category = `Compte mAI · Forfait ${tierName}`
    const barText = (percent: number) => {
      const cells = formatProgressCells({ ratio: pct(percent) / 100, width: 10 })
      return `${"█".repeat(cells.full)}${cells.partial}${"░".repeat(cells.empty)}`
    }
    const aiPct = pct(account.ai.percent)
    const imgUsed = account.images?.usedToday ?? 0
    const imgLimit = account.images?.dailyLimit ?? 0
    const imgPct = account.images ? pct(account.images.percent) : 0
    const speechPct = account.speech ? pct(account.speech.percent) : 0
    const speechReqs = account.speech?.requestsCount ?? 0
    const transcriptionMin = account.speech?.transcriptionDailyMinutesLimit
    const storagePct = account.storage ? pct(account.storage.percent) : 0
    const storageFiles = account.storage?.filesCount ?? 0

    const items: Array<{
      title: string
      value: string
      category: string
      description: string
      footer: string
      footerColor?: typeof theme.text.feedback.error.base
    }> = [
      {
        title: "Utilisation de l'IA",
        value: "mai:ai",
        category,
        description: `${Locale.number(account.ai.tokensUsed)} / ${Locale.number(account.ai.limit)} jetons · Réinit. ${formatReset(account.ai.resetsAt)}`,
        footer: `[${barText(aiPct)}] ${aiPct}%`,
        footerColor:
          aiPct >= 90 ? theme.text.feedback.error.base : aiPct >= 70 ? theme.text.feedback.warning.base : undefined,
      },
      {
        title: "Génération d'images",
        value: "mai:images",
        category,
        description: `${Locale.number(imgUsed)} / ${Locale.number(imgLimit)} images aujourd'hui · ${account.images?.resetsAt ? `Réinit. ${formatReset(account.images.resetsAt)}` : "Réinitialisation quotidienne"}`,
        footer: `[${barText(imgPct)}] ${imgPct}%`,
        footerColor:
          imgPct >= 100 ? theme.text.feedback.error.base : imgPct >= 70 ? theme.text.feedback.warning.base : undefined,
      },
      {
        title: "Audio & Synthèse vocale",
        value: "mai:speech",
        category,
        description: [
          `${speechReqs} req`,
          ...(typeof transcriptionMin === "number" ? [`Transcription : ${transcriptionMin} min/j`] : []),
          `Réinit. ${formatReset(account.speech?.resetsAt ?? account.ai.resetsAt)}`,
        ].join(" · "),
        footer: `[${barText(speechPct)}] ${speechPct}%`,
        footerColor:
          speechPct >= 90
            ? theme.text.feedback.error.base
            : speechPct >= 70
              ? theme.text.feedback.warning.base
              : undefined,
      },
      {
        title: "Stockage cloud",
        value: "mai:storage",
        category,
        description: `${storageFiles} fichier${storageFiles > 1 ? "s" : ""}`,
        footer: `[${barText(storagePct)}] ${storagePct}%`,
        footerColor: account.storage?.overLimit || storagePct >= 90 ? theme.text.feedback.error.base : undefined,
      },
    ]
    return items
  })
  // Spend shared between models would look counted twice on every row, so only the selected one shows it.
  const [active, setActive] = createSignal<string>()
  const selected = () =>
    active() ??
    maiOptions()[0]?.value ??
    go()[0]?.value ??
    localUsageOptions()[0]?.value ??
    (rows()[0] ? key(rows()[0].model) : undefined)
  const resets = () => Math.min(...rows().map((row) => row.usage.resetsAt))

  return (
    <Switch>
      <Match when={limits.info()}>
        {(info) => (
          <DialogSelect
            title="Utilisation de l’IA"
            description={[
              info().workspace.name ? `Espace de travail : ${info().workspace.name}` : undefined,
              rows().length > 0
                ? `${go().length > 0 ? "Réinitialisation des limites Console" : "Réinitialisation"} ${formatReset(resets())}`
                : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
            placeholder="Rechercher un indicateur ou un modèle"
            options={[
              ...maiOptions(),
              ...go().map((row) => ({
                title: row.title,
                value: row.value,
                category: "Forfait mAI",
                description: `réinitialisation ${formatReset(row.meter.resetsAt)}`,
                footer: `${Math.round(row.meter.percent)}% utilisé`,
                footerColor: row.meter.limited ? theme.text.feedback.error.base : undefined,
              })),
              ...localUsageOptions(),
              ...rows().map((row) => ({
                title: row.model.name,
                value: key(row.model),
                category: go().length > 0 || maiOptions().length > 0 ? "Limites Console" : undefined,
                footer: selected() === key(row.model) ? `${formatDollars(row.usage.left)} restants` : undefined,
                footerColor:
                  row.level === "out" || row.level === "reached" ? theme.text.feedback.error.base : undefined,
                onSelect: () => dialog.replace(() => <DialogUsageModel model={row.model} />),
              })),
            ]}
            onMove={(option) => setActive(option.value)}
            footer={
              mai() ? (
                <box flexDirection="column" gap={0} paddingLeft={1} paddingRight={1}>
                  <ProgressBar
                    label="IA    "
                    value={mai()!.ai.percent}
                    width={16}
                    tone={mai()!.ai.percent >= 90 ? "error" : mai()!.ai.percent >= 70 ? "warning" : "accent"}
                    shimmer
                  />
                  <ProgressBar
                    label="Images"
                    value={mai()!.images?.percent ?? 0}
                    width={16}
                    tone={(mai()!.images?.percent ?? 0) >= 100 ? "error" : "success"}
                  />
                  <ProgressBar
                    label="Audio "
                    value={mai()!.speech?.percent ?? 0}
                    width={16}
                    tone={(mai()!.speech?.percent ?? 0) >= 90 ? "error" : "accent"}
                  />
                </box>
              ) : undefined
            }
            emptyView={
              <box paddingLeft={DIALOG_LIST_INSET} paddingRight={DIALOG_LIST_INSET}>
                <text fg={theme.text.muted} wrapMode="word">
                  Aucune limite ne s’applique à vos modèles. Les modèles payants ne s’arrêtent qu’en cas de crédits
                  épuisés dans l’espace de travail.
                </text>
              </box>
            }
          />
        )}
      </Match>
      <Match when={limits.info() === null}>
        <Show
          when={localUsageOptions().length > 0}
          fallback={
            <DialogLayout header={<DialogHeader title="Utilisation de l’IA" />}>
              <text fg={theme.text.muted} wrapMode="word">
                Connectez-vous à votre compte mAI avec /login pour consulter votre quota et vos usages.
              </text>
            </DialogLayout>
          }
        >
          <DialogSelect
            title="Utilisation de l’IA"
            description="Connectez-vous avec /login pour afficher votre quota mAI."
            placeholder="Rechercher un indicateur"
            options={localUsageOptions()}
          />
        </Show>
      </Match>
      <Match when={true}>
        <DialogLayout header={<DialogHeader title="Utilisation de l’IA" />}>
          <text fg={theme.text.muted}>Chargement…</text>
        </DialogLayout>
      </Match>
    </Switch>
  )
}

/** Every limit on one model, the one setting what's left marked. */
export function DialogUsageModel(props: { model: ModelInfo }) {
  const limits = useUsageLimits()
  const theme = useTheme().surface("dialog")
  const usage = () => limits.usage(props.model)
  const short = () => {
    const value = usage()
    if (!value) return false
    const level = usageLevel(value, props.model)
    return level === "out" || level === "reached"
  }
  const workspace = () => limits.info()?.workspace.name

  return (
    <DialogLayout
      header={
        <DialogHeader
          titleView={
            <text fg={theme.text.base}>
              <span style={{ fg: theme.text.muted }}>Utilisation › </span>
              {props.model.name}
            </text>
          }
        />
      }
    >
      <Show
        when={usage()}
        fallback={<text fg={theme.text.muted}>Aucune limite ne s’applique à {props.model.name}.</text>}
      >
        {(value) => (
          <box gap={1}>
            <box>
              <text fg={short() ? theme.text.feedback.error.base : theme.text.base} attributes={TextAttributes.BOLD}>
                {formatDollars(value().left)} restants
              </text>
              <text fg={theme.text.muted}>Réinitialisation {formatReset(value().resetsAt)}</text>
            </box>
            <box>
              <text fg={theme.text.muted}>Limites</text>
              <For each={value().limits}>
                {(item, index) => (
                  <box>
                    <text fg={theme.text.base}>
                      <span
                        style={{
                          fg:
                            index() > 0
                              ? theme.text.muted
                              : value().reached
                                ? theme.text.feedback.error.base
                                : theme.text.feedback.warning.base,
                        }}
                      >
                        {index() === 0 ? "•" : "-"}{" "}
                      </span>
                      {formatDollars(item.spent)} utilisés sur {formatDollars(item.budget.limit)}
                    </text>
                    <box paddingLeft={2}>
                      <text fg={theme.text.muted} wrapMode="word">
                        {limitScope(item.budget, workspace())}
                      </text>
                    </box>
                  </box>
                )}
              </For>
            </box>
          </box>
        )}
      </Show>
    </DialogLayout>
  )
}

const GO_WINDOWS = [
  ["rolling", "5 heures"],
  ["weekly", "Hebdomadaire"],
  ["monthly", "Mensuel"],
] as const

// Chaque alerte s'affiche une fois par modèle pendant l'exécution de mAICLI, quel que soit le nombre de sessions.
const warned = new Set<string>()

/** Reloads limits as the session's turns end, and warns once as the selected model runs low and once at its limit. */
export function useUsageAlerts(sessionID: () => string) {
  const data = useData()
  const local = useLocal()
  const toast = useToast()
  const keymap = Keymap.use()
  const limits = useUsageLimits()
  onCleanup(
    data.on("session.execution.succeeded", (event) => {
      if (event.data.sessionID === sessionID() && limits.info()) limits.load(true)
    }),
  )
  createEffect(() => {
    const selected = local.model.current()
    const model = limits
      .models()
      .find((item) => item.providerID === selected?.providerID && item.id === selected?.modelID)
    const usage = model && limits.usage(model)
    if (!model || !usage) return
    const level = usageLevel(usage, model)
    if (level === "plenty") return
    const key = `${model.providerID}/${model.id}:${level === "reached" ? "reached" : "low"}`
    if (warned.has(key)) return
    warned.add(key)
    if (level === "reached") {
      toast.show({
        title: `Limite atteinte pour ${model.name}`,
        message: `Réinitialisation ${formatReset(usage.resetsAt)}`,
        variant: "error",
        action: { label: "Changer de modèle", run: () => keymap.dispatch("model.list") },
      })
      return
    }
    toast.show({
      title: `Niveau bas sur ${model.name}`,
      message: `${formatDollars(usage.left)} restants · réinitialisation ${formatReset(usage.resetsAt)}`,
      variant: "warning",
      action: { label: "Voir l’utilisation", run: () => keymap.dispatch("usage.show") },
    })
  })
}

/** Why a turn stopped at a usage limit or for lack of credits, and how to keep going; nothing for other errors. */
export function useLimitNotice(message: () => SessionMessageAssistant) {
  const limits = useUsageLimits()
  const shortcut = Keymap.useShortcut("model.list")
  return createMemo(() => {
    const value = message()
    const error = value.error
    if (!error) return
    const reset = refusalReset(error) ?? retryReset(error, value.time.completed ?? value.time.created)
    const resets = reset === undefined ? "" : `Réinitialisation ${formatReset(reset)}. `
    const name =
      limits.models().find((item) => item.providerID === value.model.providerID && item.id === value.model.id)?.name ??
      value.model.id
    if (error.type === "provider.go-limit")
      return {
        title: `Limite d’utilisation mAICLI ${[goLimitName(error), "atteinte"].filter(Boolean).join(" ")}`,
        body: `${resets}Passez à un modèle gratuit avec`,
        key: shortcut() ?? "/models",
        link: {
          label: "Gérez votre forfait ou activez l’usage supplémentaire sur votre compte mAI :",
          href: goLimitLink(error),
        },
      }
    if (error.type === "provider.model-budget-limit")
      return {
        title: `Limite d’utilisation de ${name} atteinte`,
        body: `${resets}Changez de modèle avec`,
        key: shortcut() ?? "/models",
      }
    if (error.type === "provider.budget-limit")
      return {
        title: "Limite d’utilisation atteinte",
        body: `${resets}Les modèles payants sont en pause. Passez à un modèle gratuit avec`,
        key: shortcut() ?? "/models",
      }
    if (error.status === 402 && limits.served(value.model.providerID))
      return {
        title: `${limits.info()?.workspace.name ?? "Votre espace"} n’a plus de crédits`,
        body: "Les modèles payants sont en pause jusqu’à l’ajout de crédits sur votre compte mAI.",
      }
    return undefined
  })
}

export function UsageLimitNotice(props: {
  notice: { title: string; body: string; key?: string; link?: { label: string; href: string } }
}) {
  const theme = useTheme()
  return (
    <box
      marginLeft={2}
      border={["left"]}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={theme.border.base}
      paddingLeft={1}
      paddingTop={1}
      paddingBottom={1}
    >
      <text fg={theme.text.base}>{props.notice.title}</text>
      <text fg={theme.text.muted} wrapMode="word">
        {props.notice.body}
        <Show when={props.notice.key}>
          {(key) => (
            <>
              {" "}
              <span style={{ fg: theme.text.base }}>{key()}</span> pour continuer.
            </>
          )}
        </Show>
      </text>
      <Show when={props.notice.link}>
        {(link) => (
          <box paddingTop={1}>
            <text fg={theme.text.muted} wrapMode="word">
              {link().label}
            </text>
            <Link href={link().href} fg={theme.text.base} />
          </box>
        )}
      </Show>
    </box>
  )
}
