import { createUniqueId, type ComponentProps } from "solid-js"

/**
 * Wordmark vectoriel géométrique « mAI Code » (grille 234×42 mise à l’échelle en 720×129)
 * utilisé sur l’écran d’accueil et l’écran de démarrage premier lancement.
 */
export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()
  const sx = 720 / 234
  const sy = 129 / 42

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 720 129"
      fill="none"
      aria-label="mAI Code"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <g
            transform={`scale(${sx} ${sy})`}
            opacity={props.muted === false ? 1 : 0.16 * 0.7}
            fill={props.outline ? "none" : "currentColor"}
            stroke={props.outline ? "currentColor" : undefined}
            stroke-width={props.outline ? 1 : undefined}
          >
            {/* m */}
            <path pathLength={props.outline ? 1 : undefined} d="M0 6H30V36H24V12H18V36H12V12H6V36H0V6Z" />
            {/* A */}
            <path
              pathLength={props.outline ? 1 : undefined}
              d="M36 6H66V36H60V24H42V36H36V6ZM42 12V18H60V12H42Z"
            />
            {/* I */}
            <path pathLength={props.outline ? 1 : undefined} d="M72 6H90V12H84V30H90V36H72V30H78V12H72V6Z" />
            {/* C */}
            <path pathLength={props.outline ? 1 : undefined} d="M144 12H126V30H144V36H120V6H144V12Z" />
            {/* o */}
            <path pathLength={props.outline ? 1 : undefined} d="M168 12H156V30H168V12ZM174 36H150V6H174V36Z" />
            {/* d */}
            <path
              pathLength={props.outline ? 1 : undefined}
              d="M198 12H186V30H198V12ZM204 36H180V6H198V0H204V36Z"
            />
            {/* e */}
            <path
              pathLength={props.outline ? 1 : undefined}
              d="M216 12V18H228V12H216ZM234 24H216V30H234V36H210V6H234V24Z"
            />
          </g>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="129">
          <rect width="720" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="360" y1="68" x2="360" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
