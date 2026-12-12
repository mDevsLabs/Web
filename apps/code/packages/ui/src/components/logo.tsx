import { type ComponentProps } from "solid-js"
import brandLogoUrl from "../assets/brand/logo.png"

export { brandLogoUrl }

export const Mark = (props: { class?: string }) => {
  return (
    <img
      src={brandLogoUrl}
      alt="mAI Code"
      draggable={false}
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
    />
  )
}

export const Splash = (props: Pick<ComponentProps<"div">, "ref" | "class">) => {
  return (
    <div
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <img src={brandLogoUrl} alt="mAI Code" draggable={false} data-slot="logo-splash-image" />
    </div>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <div data-component="logo-lockup" classList={{ [props.class ?? ""]: !!props.class }} aria-label="mAI Code">
      <img src={brandLogoUrl} alt="" aria-hidden="true" draggable={false} data-slot="logo-lockup-image" />
      <span data-slot="logo-lockup-wordmark">
        <span data-slot="logo-lockup-mai">mAI</span>
        <span data-slot="logo-lockup-code">Code</span>
      </span>
    </div>
  )
}
