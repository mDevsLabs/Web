import { Show, createMemo, splitProps, type ComponentProps } from "solid-js"

export interface ProgressBarProps extends ComponentProps<"div"> {
  value?: number
  max?: number
  indeterminate?: boolean
  label?: string
  detail?: string
  tone?: "neutral" | "brand" | "success" | "warning" | "error"
}

/**
 * Barre de progression déterministe ou indéterminée avec reflet animé respectant `prefers-reduced-motion`.
 */
export function ProgressBar(props: ProgressBarProps) {
  const [local, others] = splitProps(props, [
    "value",
    "max",
    "indeterminate",
    "label",
    "detail",
    "tone",
    "class",
    "classList",
  ])

  const percent = createMemo(() => {
    if (local.indeterminate) return undefined
    const max = local.max && local.max > 0 ? local.max : 100
    const raw = typeof local.value === "number" && Number.isFinite(local.value) ? local.value : 0
    return Math.max(0, Math.min(100, Math.round((raw / max) * 100)))
  })

  return (
    <div
      {...others}
      role="progressbar"
      aria-label={local.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent()}
      data-component="progress-bar"
      data-tone={local.tone ?? "brand"}
      data-indeterminate={local.indeterminate ? "true" : undefined}
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <Show when={local.label || local.detail || percent() !== undefined}>
        <div data-slot="progress-bar-header">
          <Show when={local.label}>
            <span data-slot="progress-bar-label">{local.label}</span>
          </Show>
          <span data-slot="progress-bar-meta">
            <Show when={local.detail}>
              <span>{local.detail}</span>
            </Show>
            <Show when={percent() !== undefined}>
              <span>{percent()} %</span>
            </Show>
          </span>
        </div>
      </Show>
      <div data-slot="progress-bar-track">
        <div
          data-slot="progress-bar-fill"
          style={percent() !== undefined ? { width: `${percent()}%` } : undefined}
        />
      </div>
    </div>
  )
}
