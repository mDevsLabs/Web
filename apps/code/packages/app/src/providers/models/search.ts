import fuzzysort from "fuzzysort"
import { isFreeModel } from "./models"
import { makerOf } from "./presets"

export type SearchableModel = {
  readonly id: string
  readonly name: string
  readonly family?: string
  readonly provider: { readonly id: string; readonly name: string }
  readonly cost?: { readonly input: number }
  readonly variants?: Record<string, unknown>
  readonly capabilities?: {
    readonly reasoning?: boolean
    readonly toolcall?: boolean
    readonly input?: {
      readonly text?: boolean
      readonly image?: boolean
      readonly pdf?: boolean
      readonly audio?: boolean
      readonly video?: boolean
    }
  }
}

/** Normalise une chaîne pour la recherche de modèles (sans accents ni ponctuation). */
export const normalizeModelSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")

/** Construit la liste des champs et mots-clés interrogeables pour un modèle. */
export function modelSearchFields(model: SearchableModel): string[] {
  const fields: (string | undefined)[] = [
    model.name,
    model.id,
    model.provider.name,
    model.provider.id,
    model.family,
    makerOf(model),
  ]

  if (isFreeModel(model)) fields.push("gratuit", "gratuite", "free")
  if (model.capabilities?.reasoning || (model.variants && Object.keys(model.variants).length > 0)) {
    fields.push("raisonnement", "reasoning", "reflexion")
  }
  if (model.capabilities?.input?.image) fields.push("vision", "image", "images", "photo")
  if (model.capabilities?.input?.pdf) fields.push("pdf", "document")
  if (model.capabilities?.input?.audio) fields.push("audio", "voix")
  if (model.capabilities?.input?.video) fields.push("video")
  if (model.capabilities?.toolcall) fields.push("outils", "tools", "fonctions")

  return fields.filter((value): value is string => Boolean(value))
}

function fieldWeight(index: number) {
  if (index === 0) return 4
  if (index === 1) return 2.5
  if (index <= 3) return 1.5
  return 1
}

/** Calcule un score de pertinence entre une requête et les champs d'un modèle, ou `undefined` sans correspondance. */
export function scoreModelSearch(query: string, values: readonly (string | undefined)[]): number | undefined {
  const search = normalizeModelSearch(query)
  if (!search) return 0

  const compactSearch = search.replaceAll(" ", "")
  const normalizedFields = values.map((value) => (value ? normalizeModelSearch(value) : "")).filter(Boolean)

  if (normalizedFields.length === 0) return undefined

  let best = -1

  for (let i = 0; i < normalizedFields.length; i += 1) {
    const field = normalizedFields[i]!
    const compact = field.replaceAll(" ", "")
    const weight = fieldWeight(i)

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

    // Tolère les fautes de frappe et abréviations raisonnables sans accepter le bruit lointain.
    if (compactSearch.length >= 3) {
      const fuzzy = fuzzysort.single(compactSearch, compact) ?? fuzzysort.single(search, field)
      if (fuzzy && fuzzy.score > -1200) {
        best = Math.max(best, Math.max(10, (1200 + fuzzy.score) * weight))
      }
    }
  }

  // Correspondance multi-mots répartie sur plusieurs champs (ex: « openai gpt 5 », « vision gratuit »).
  const tokens = search.split(" ")
  if (tokens.length > 1) {
    const combined = normalizedFields.join(" ")
    const combinedCompact = combined.replaceAll(" ", "")
    let tokenScore = 0
    let matchedAll = true

    for (const token of tokens) {
      if (combined.includes(token) || combinedCompact.includes(token)) {
        const hitIndex = normalizedFields.findIndex(
          (field) => field.includes(token) || field.replaceAll(" ", "").includes(token),
        )
        const weight = hitIndex >= 0 ? fieldWeight(hitIndex) : 1
        tokenScore += 1_200 * weight
        continue
      }

      if (token.length >= 3) {
        const fuzzyHit = normalizedFields
          .map((field, index) => ({ result: fuzzysort.single(token, field), index }))
          .find((entry) => entry.result && entry.result.score > -800)
        if (fuzzyHit?.result) {
          tokenScore += Math.max(10, (800 + fuzzyHit.result.score) * fieldWeight(fuzzyHit.index))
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

export const matchesModelSearch = (query: string, values: readonly (string | undefined)[]) =>
  scoreModelSearch(query, values) !== undefined

/** Filtre et trie les modèles selon leur pertinence pour la requête donnée. */
export function rankModelSearch<T>(
  query: string,
  items: readonly T[],
  fieldsOf: (item: T) => readonly (string | undefined)[],
  tieBreak?: (a: T, b: T) => number,
): T[] {
  const search = normalizeModelSearch(query)
  if (!search) return [...items]

  return items
    .map((item, index) => ({ item, score: scoreModelSearch(query, fieldsOf(item)), index }))
    .filter((entry): entry is { item: T; score: number; index: number } => entry.score !== undefined)
    .toSorted((a, b) => b.score - a.score || tieBreak?.(a.item, b.item) || a.index - b.index)
    .map((entry) => entry.item)
}
