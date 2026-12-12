import { brandLogoUrl } from "@mdevs/mai-ui/logo"

export function AnimatedWordmark(props: { active: boolean }) {
  return (
    <div
      class="settings-about-wordmark inline-flex items-center gap-3 select-none"
      data-active={props.active ? "true" : "false"}
      aria-hidden="true"
    >
      <img
        src={brandLogoUrl}
        alt=""
        draggable={false}
        class="size-10 rounded-xl shadow-[0_6px_20px_rgba(0,0,0,0.22)] ring-1 ring-white/10"
      />
      <span class="text-[22px] leading-none tracking-[-0.025em] font-semibold text-v2-text-text-base">
        <span class="font-medium text-v2-text-text-muted">mAI</span> <span>Code</span>
      </span>
    </div>
  )
}
