import { brandLogoUrl } from "@mdevs/mai-ui/logo"

export function MaiCodeLogo(props: { class?: string }) {
  return (
    <img
      src={brandLogoUrl}
      alt="mAI Code"
      draggable={false}
      class={`rounded-[4px] object-contain ${props.class ?? ""}`}
      data-component="mai-logo"
      aria-hidden="true"
    />
  )
}
