import { For, Show, splitProps, type ComponentProps } from "solid-js"

export type SavedCommandItem = {
  readonly id: string
  readonly label: string
  readonly command: string
  readonly cwd?: string
  readonly pinned?: boolean
  readonly running?: boolean
}

export interface SavedCommandBarProps extends ComponentProps<"div"> {
  items: readonly SavedCommandItem[]
  onRun?: (item: SavedCommandItem) => void
  onPinToggle?: (item: SavedCommandItem) => void
  onRemove?: (item: SavedCommandItem) => void
  onAdd?: () => void
  emptyText?: string
}

/**
 * Trie les commandes sauvegardées en plaçant les entrées épinglées en tête tout en conservant leur ordre relatif.
 */
export function sortSavedCommands(items: readonly SavedCommandItem[]): SavedCommandItem[] {
  const pinned: SavedCommandItem[] = []
  const regular: SavedCommandItem[] = []
  for (const item of items) {
    if (item.pinned) pinned.push(item)
    else regular.push(item)
  }
  return [...pinned, ...regular]
}

/**
 * Barre de raccourcis pour exécuter, épingler ou retirer des commandes sauvegardées en mode dev.
 */
export function SavedCommandBar(props: SavedCommandBarProps) {
  const [local, others] = splitProps(props, [
    "items",
    "onRun",
    "onPinToggle",
    "onRemove",
    "onAdd",
    "emptyText",
    "class",
    "classList",
  ])

  const ordered = () => sortSavedCommands(local.items)

  return (
    <div
      {...others}
      data-component="saved-command-bar"
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <div data-slot="saved-command-bar-list">
        <Show
          when={ordered().length > 0}
          fallback={
            <span data-slot="saved-command-bar-empty">
              {local.emptyText ?? "Aucune commande sauvegardée"}
            </span>
          }
        >
          <For each={ordered()}>
            {(item) => (
              <div
                data-slot="saved-command-chip"
                data-pinned={item.pinned ? "true" : undefined}
                data-running={item.running ? "true" : undefined}
              >
                <button
                  type="button"
                  data-slot="saved-command-run"
                  title={item.command}
                  disabled={item.running}
                  onClick={() => local.onRun?.(item)}
                >
                  <span data-slot="saved-command-dot" aria-hidden="true" />
                  <span data-slot="saved-command-label">{item.label}</span>
                  <code data-slot="saved-command-code">{item.command}</code>
                </button>
                <Show when={local.onPinToggle}>
                  <button
                    type="button"
                    data-slot="saved-command-action"
                    aria-label={item.pinned ? `Désépingler ${item.label}` : `Épingler ${item.label}`}
                    title={item.pinned ? "Désépingler" : "Épingler"}
                    onClick={() => local.onPinToggle?.(item)}
                  >
                    {item.pinned ? "★" : "☆"}
                  </button>
                </Show>
                <Show when={local.onRemove}>
                  <button
                    type="button"
                    data-slot="saved-command-action"
                    aria-label={`Supprimer ${item.label}`}
                    title="Supprimer"
                    onClick={() => local.onRemove?.(item)}
                  >
                    ×
                  </button>
                </Show>
              </div>
            )}
          </For>
        </Show>
        <Show when={local.onAdd}>
          <button
            type="button"
            data-slot="saved-command-add"
            onClick={() => local.onAdd?.()}
          >
            + Ajouter une commande
          </button>
        </Show>
      </div>
    </div>
  )
}
