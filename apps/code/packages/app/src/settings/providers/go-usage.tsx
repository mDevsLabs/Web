import { useDialog } from "@mdevs/mai-ui/context/dialog"
import { createEffect, Show } from "solid-js"
import { useData } from "@/runtime/server/current"
import { DialogUsage } from "@/usage/dialog"
import { GoMeter } from "@/usage/go-meter"

/**
 * The workspace's Go allowance on the connected MaiCode Go row. It shows only once the workspace reports an
 * allowance, so a Go connection without a subscription shows nothing.
 */
export function SettingsGoUsage(props: { directory: string | undefined }) {
  const data = useData()
  const dialog = useDialog()
  const location = () => (props.directory ? { directory: props.directory } : data.location.default())

  createEffect(() => void data.location.usage.sync(location()).catch(() => undefined))

  return (
    <Show
      when={data.location.usage.limits(location())?.go}
      fallback={
        <Show when={data.location.usage.limits(location())?.mai}>
          {(mai) => (
            <button
              type="button"
              class="ms-auto text-xs tabular-nums text-v2-text-text-muted hover:text-v2-text-text-base"
              onClick={() => void dialog.show(() => <DialogUsage location={location()} />)}
            >
              {Math.round(mai().ai.percent)}% consommé
            </button>
          )}
        </Show>
      }
    >
      {(go) => (
        <span class="ms-auto flex min-w-0">
          <GoMeter go={go()} onViewAll={() => void dialog.show(() => <DialogUsage location={location()} />)} />
        </span>
      )}
    </Show>
  )
}
