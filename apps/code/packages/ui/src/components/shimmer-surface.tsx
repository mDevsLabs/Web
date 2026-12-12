import { splitProps, type ParentProps, type ComponentProps } from "solid-js"

export interface ShimmerSurfaceProps extends ParentProps<ComponentProps<"div">> {
  active?: boolean
  tone?: "prism" | "brand" | "subtle"
}

/**
 * Conteneur de surface avec halo prismatique discret lorsque l'état actif est engagé.
 */
export function ShimmerSurface(props: ShimmerSurfaceProps) {
  const [local, others] = splitProps(props, ["active", "tone", "children", "class", "classList"])

  return (
    <div
      {...others}
      data-component="shimmer-surface"
      data-active={local.active ? "true" : "false"}
      data-tone={local.tone ?? "prism"}
      classList={{
        ...local.classList,
        [local.class ?? ""]: !!local.class,
      }}
    >
      <div data-slot="shimmer-surface-inner">{local.children}</div>
    </div>
  )
}
