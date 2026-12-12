import * as fuzzysort from "fuzzysort"
import { createMemo, createSignal } from "solid-js"
import { useData } from "../context/data"
import { useLocal } from "../context/local"
import { useLocation } from "../context/location"
import { modelPreferenceKey } from "../model-preference"
import { DialogSelect, type DialogSelectOption } from "../ui/dialog-select"
import { FavoriteMarker, ModelDetail, prioritizeFavorites } from "./model-options"

/** Sélecteur des modèles mAI lorsque le compte n'est pas encore synchronisé. */
export function DialogFreeModels(props: {
  onSelect: (providerID: string, modelID: string) => void
  onConnect: () => void
}) {
  const local = useLocal()
  const data = useData()
  const location = useLocation()
  const [query, setQuery] = createSignal("")
  const favoritePriority = new Set(local.model.favorite().map(modelPreferenceKey))
  const recentRank = new Map(local.model.recent().map((item, index) => [modelPreferenceKey(item), index]))
  const isFavorite = (value: { providerID: string; modelID: string } | undefined) =>
    value !== undefined &&
    local.model.favorite().some((item) => item.providerID === value.providerID && item.modelID === value.modelID)

  const options = createMemo((): DialogSelectOption<{ providerID: string; modelID: string }>[] => {
    const all = (data.location.model.list(location.ref) ?? [])
      .filter((model) => model.status !== "deprecated" && model.providerID === "mai")
      .map((model) => {
        const value = { providerID: model.providerID, modelID: model.id }
        return {
          value,
          title: model.name,
          footer: isFavorite(value) ? <FavoriteMarker /> : undefined,
          detail: () => <ModelDetail model={model} price={false} />,
          onSelect: () => props.onSelect(model.providerID, model.id),
        }
      })
    const needle = query().trim()
    if (!needle && all.length === 0) {
      return [
        {
          value: { providerID: "mai", modelID: "__connect__" },
          title: "Se connecter à mAI (/login)",
          footer: "Aucun modèle disponible",
          detail: "Connectez votre compte mAI pour accéder aux modèles et envoyer des messages.",
          onSelect: () => props.onConnect(),
        },
      ]
    }
    if (needle)
      return prioritizeFavorites(
        fuzzysort.go(needle, all, { key: "title" }).map((item) => item.obj),
        favoritePriority,
      )
    const rank = (option: (typeof all)[number]) => recentRank.get(modelPreferenceKey(option.value)) ?? Infinity
    return prioritizeFavorites(
      all.toSorted((a, b) => rank(a) - rank(b)),
      favoritePriority,
    )
  })

  return (
    <DialogSelect<{ providerID: string; modelID: string }>
      title="Modèles mAI"
      description="Connectez votre compte mAI (/login) pour accéder à tous vos modèles"
      options={options()}
      actions={[
        {
          command: "model.dialog.provider",
          title: "Compte mAI",
          selection: "none",
          onTrigger: props.onConnect,
        },
        {
          command: "model.dialog.favorite",
          title: (option) => (isFavorite(option?.value) ? "retirer favori" : "favori"),
          disabled: (option) => !option || option.value.modelID === "__connect__",
          onTrigger: (option) => {
            if (option.value.modelID === "__connect__") return
            local.model.toggleFavorite(option.value)
          },
        },
      ]}
      emptyView={<text>Aucun modèle disponible hors connexion. Connectez votre compte mAI (/login).</text>}
      onFilter={setQuery}
      flat={true}
      skipFilter={true}
      current={local.model.current()}
    />
  )
}
