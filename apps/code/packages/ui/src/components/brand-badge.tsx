import { Show, splitProps, type ComponentProps } from "solid-js"
import { brandLogoUrl } from "./logo"

export interface BrandBadgeProps extends ComponentProps<"div"> {
  label?: string
  version?: string
  channel?: "prod" | "beta" | "dev"
  pulse?: boolean
}

/**
 * Badge de marque mAI Code affichant le logo officiel, la version active et le canal.
 */
export function BrandBadge(props: BrandBadgeProps) {
  const [local, others] = splitProps(props, ["label", "version", "channel", "pulse", "class", "classList"])

  return (
    <div
      {...others}
      data-component="brand-badge"
      data-channel={local.channel ?? "prod"}
      data-pulse={local.pulse ? "true" : undefined}
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <span data-slot="brand-badge-emblem" aria-hidden="true">
        <img src={brandLogoUrl} alt="" draggable={false} />
      </span>
      <span data-slot="brand-badge-name">{local.label ?? "mAI Code"}</span>
      <Show when={local.version}>
        <span data-slot="brand-badge-version">v{local.version!.replace(/^v/, "")}</span>
      </Show>
      <Show when={local.channel && local.channel !== "prod"}>
        <span data-slot="brand-badge-channel">{local.channel}</span>
      </Show>
    </div>
  )
}
