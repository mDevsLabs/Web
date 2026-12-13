import type { ModelInfo } from "@mdevs/mai-client"
import * as fuzzysort from "fuzzysort"
import { For, Show } from "solid-js"
import { useTheme } from "../context/theme"
import { modelPreferenceKey } from "../model-preference"

export function prioritizeFavorites<T extends { value: { providerID: string; modelID: string } }>(
  options: T[],
  favorites: Set<string>,
) {
  return options.toSorted(
    (a, b) => Number(favorites.has(modelPreferenceKey(b.value))) - Number(favorites.has(modelPreferenceKey(a.value))),
  )
}

// The server owns model order (`Model.available()`: preferred free models first when signed out, newest first
// otherwise). This only applies the picker's grouping and keeps the server's order for everything else.
export function sortModelOptions<
  T extends {
    providerID?: string
    providerName?: string
    free?: boolean
  },
>(options: T[], grouped = true) {
  return options.toSorted((a, b) => {
    const provider = grouped
      ? Number(b.providerID === "mai-go") - Number(a.providerID === "mai-go") ||
        Number(b.providerID === "mai") - Number(a.providerID === "mai")
      : 0
    if (provider !== 0) return provider

    const name = grouped ? (a.providerName ?? "").localeCompare(b.providerName ?? "") : 0
    if (name !== 0) return name

    return Number(b.free === true) - Number(a.free === true)
  })
}

export function isFreeModel(_model: { cost?: ReadonlyArray<{ input: number }> }) {
  return false
}

function normalizeModelQuery(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

/** Construit un texte de recherche enrichi (ID, famille, fournisseur, capacités et gratuité). */
export function modelSearchText(model: ModelInfo, providerName?: string) {
  const inputCaps = model.capabilities?.input ?? []
  const tokens: string[] = [model.id, providerName ?? model.providerID, model.providerID]
  if (model.family) tokens.push(model.family)
  if (isFreeModel(model)) tokens.push("gratuit", "gratuite", "free")
  if ((model.variants?.length ?? 0) > 0) tokens.push("raisonnement", "reasoning", "reflexion")
  if (inputCaps.includes("image")) tokens.push("vision", "image", "images", "photo")
  if (inputCaps.includes("pdf")) tokens.push("pdf", "document")
  if (inputCaps.includes("audio")) tokens.push("audio", "voix")
  if (inputCaps.includes("video")) tokens.push("video")
  if (model.capabilities?.tools) tokens.push("outils", "tools")
  return tokens.filter(Boolean).join(" ")
}

function scoreTuiOption(query: string, fields: readonly (string | undefined)[]): number | undefined {
  const search = normalizeModelQuery(query)
  if (!search) return 0
  const compactSearch = search.replaceAll(" ", "")
  const normalized = fields.map((value) => (value ? normalizeModelQuery(value) : "")).filter(Boolean)
  if (normalized.length === 0) return undefined

  let best = -1
  for (let i = 0; i < normalized.length; i += 1) {
    const field = normalized[i]!
    const compact = field.replaceAll(" ", "")
    const weight = i === 0 ? 4 : i === 1 ? 2 : 1
    if (field === search || compact === compactSearch) {
      best = Math.max(best, 10_000 * weight - field.length)
      continue
    }
    if (field.startsWith(search) || compact.startsWith(compactSearch)) {
      best = Math.max(best, 5_000 * weight - field.length)
      continue
    }
    if (field.includes(search) || compact.includes(compactSearch)) {
      best = Math.max(best, 2_500 * weight - field.length)
      continue
    }
    if (compactSearch.length >= 3) {
      const fuzzy = fuzzysort.single(compactSearch, compact) ?? fuzzysort.single(search, field)
      if (fuzzy && fuzzy.score > -1200) {
        best = Math.max(best, Math.max(10, (1200 + fuzzy.score) * weight))
      }
    }
  }

  const words = search.split(" ")
  if (words.length > 1) {
    const combined = normalized.join(" ")
    const combinedCompact = combined.replaceAll(" ", "")
    let tokenScore = 0
    let matchedAll = true
    for (const token of words) {
      if (combined.includes(token) || combinedCompact.includes(token)) {
        const hitIndex = normalized.findIndex((f) => f.includes(token) || f.replaceAll(" ", "").includes(token))
        tokenScore += 1_200 * (hitIndex === 0 ? 4 : hitIndex === 1 ? 2 : 1)
        continue
      }
      if (token.length >= 3) {
        const fuzzyHit = normalized.find((f) => {
          const hit = fuzzysort.single(token, f)
          return hit !== null && hit.score > -800
        })
        if (fuzzyHit) {
          tokenScore += 600
          continue
        }
      }
      matchedAll = false
      break
    }
    if (matchedAll) best = Math.max(best, tokenScore)
  }

  return best >= 0 ? best : undefined
}

/** Filtre et ordonne les options modèles TUI par pertinence, avec les favoris en départage à score proche. */
export function rankTuiModels<
  T extends {
    title: string
    category?: string
    searchText?: string
    value: { providerID: string; modelID: string }
  },
>(query: string, options: readonly T[], favoritePriority?: ReadonlySet<string>): T[] {
  if (!normalizeModelQuery(query)) return [...options]

  return options
    .map((option, index) => ({
      option,
      index,
      score: scoreTuiOption(query, [option.title, option.value.modelID, option.searchText, option.category]),
      favorite: favoritePriority?.has(modelPreferenceKey(option.value)) ? 1 : 0,
    }))
    .filter(
      (entry): entry is { option: T; index: number; score: number; favorite: number } => entry.score !== undefined,
    )
    .toSorted((a, b) => {
      // Les favoris départagent uniquement les scores équivalents sans masquer une meilleure correspondance exacte.
      const diff = b.score - a.score
      if (Math.abs(diff) > 250) return diff
      return b.favorite - a.favorite || diff || a.index - b.index
    })
    .map((entry) => entry.option)
}

/** The favorite marker. A styled span keeps its color on the highlighted row, where plain trailing text turns secondary. */
export function FavoriteMarker() {
  const theme = useTheme().surface("dialog")
  return <span style={{ fg: theme.text.formfield.selected }}>*</span>
}

/**
 * Price, input modalities, context window and reasoning support for the selected model, after what its usage limits
 * leave when `usage` says so.
 */
export function ModelDetail(props: {
  model: ModelInfo
  price?: boolean
  usage?: { readonly text: string; readonly danger?: boolean }
}) {
  const theme = useTheme().surface("dialog")
  const price = () => {
    const cost = props.model.cost[0]
    if (!cost || cost.input === 0) return ""
    return `$${dollars(cost.input)}/$${dollars(cost.output)}`
  }
  const facts = () =>
    [
      props.model.capabilities.input.map(modality).join(", "),
      tokens(props.model.limit.context),
      ...(props.model.variants.length > 0 ? ["Raisonnement"] : []),
    ].filter(Boolean)
  const list = (items: string[]) => (
    <text fg={theme.text.muted} wrapMode="none" flexShrink={0}>
      <For each={items}>
        {(fact, index) => (
          <>
            {index() > 0 && <span style={{ fg: theme.hue.neutral[400] }}> · </span>}
            {fact}
          </>
        )}
      </For>
    </text>
  )
  return (
    <Show
      when={props.usage}
      fallback={
        <box flexDirection="row" justifyContent={props.price === false ? "flex-start" : "space-between"} gap={2}>
          <Show when={props.price !== false}>
            <text fg={theme.text.muted} wrapMode="none">
              {price()}
            </text>
          </Show>
          {list(facts())}
        </box>
      }
    >
      {(usage) => (
        <box flexDirection="row" justifyContent="space-between" gap={2}>
          <text fg={usage().danger ? theme.text.feedback.error.base : theme.text.muted} wrapMode="none">
            {usage().text}
          </text>
          {list([...(price() ? [`${price()} par 1M`] : []), ...facts()].filter(Boolean))}
        </box>
      )}
    </Show>
  )
}

function dollars(value: number) {
  return String(Number(value.toFixed(2)))
}

function modality(value: string) {
  if (value === "pdf") return "PDF"
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function tokens(value: number) {
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(1))}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`
  return String(value)
}
