import { Show, splitProps, type ParentProps, type ComponentProps } from "solid-js"

export type ConflictFileStatus = "conflicted" | "resolved" | "clean"

export type ConflictViewMode = "unified" | "split" | "merged"

export interface ConflictDiffCardProps extends ParentProps<ComponentProps<"div">> {
  filePath: string
  status: ConflictFileStatus
  hunkCount?: number
  mode?: ConflictViewMode
  busy?: boolean
  onModeChange?: (mode: ConflictViewMode) => void
  onKeepOurs?: () => void
  onTakeTheirs?: () => void
  onMarkResolved?: () => void
  onLaunchAgent?: () => void
}

const STATUS_LABELS: Record<ConflictFileStatus, string> = {
  conflicted: "Conflit",
  resolved: "Résolu",
  clean: "Propre",
}

/**
 * Carte d'en-tête et d'actions rapides pour l'inspection et la résolution d'un fichier en conflit Git.
 */
export function ConflictDiffCard(props: ConflictDiffCardProps) {
  const [local, others] = splitProps(props, [
    "filePath",
    "status",
    "hunkCount",
    "mode",
    "busy",
    "onModeChange",
    "onKeepOurs",
    "onTakeTheirs",
    "onMarkResolved",
    "onLaunchAgent",
    "children",
    "class",
    "classList",
  ])

  const activeMode = () => local.mode ?? "split"

  return (
    <div
      {...others}
      data-component="conflict-diff-card"
      data-status={local.status}
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <div data-slot="conflict-diff-header">
        <div data-slot="conflict-diff-title">
          <span data-slot="conflict-diff-status">{STATUS_LABELS[local.status]}</span>
          <code data-slot="conflict-diff-path">{local.filePath}</code>
          <Show when={typeof local.hunkCount === "number"}>
            <span data-slot="conflict-diff-hunks">
              {local.hunkCount} {local.hunkCount! > 1 ? "blocs" : "bloc"}
            </span>
          </Show>
        </div>
        <div data-slot="conflict-diff-controls">
          <Show when={local.onModeChange}>
            <div data-slot="conflict-diff-modes" role="tablist" aria-label="Mode d'affichage du diff">
              {(
                [
                  ["split", "Côte à côte"],
                  ["unified", "Unifié"],
                  ["merged", "Édition"],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode() === value}
                  data-slot="conflict-diff-mode"
                  data-active={activeMode() === value ? "true" : undefined}
                  onClick={() => local.onModeChange?.(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </Show>
          <Show when={local.onKeepOurs}>
            <button
              type="button"
              data-slot="conflict-diff-btn"
              disabled={local.busy}
              onClick={() => local.onKeepOurs?.()}
            >
              Garder mAI Code
            </button>
          </Show>
          <Show when={local.onTakeTheirs}>
            <button
              type="button"
              data-slot="conflict-diff-btn"
              disabled={local.busy}
              onClick={() => local.onTakeTheirs?.()}
            >
              Prendre amont
            </button>
          </Show>
          <Show when={local.onLaunchAgent}>
            <button
              type="button"
              data-slot="conflict-diff-btn"
              data-variant="accent"
              disabled={local.busy}
              onClick={() => local.onLaunchAgent?.()}
            >
              Résoudre avec mAI Code
            </button>
          </Show>
          <Show when={local.onMarkResolved && local.status === "conflicted"}>
            <button
              type="button"
              data-slot="conflict-diff-btn"
              data-variant="success"
              disabled={local.busy}
              onClick={() => local.onMarkResolved?.()}
            >
              Marquer résolu
            </button>
          </Show>
        </div>
      </div>
      <Show when={local.children}>
        <div data-slot="conflict-diff-body">{local.children}</div>
      </Show>
    </div>
  )
}
