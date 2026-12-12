import { Show } from "solid-js"

export function SessionHeaderSpacer(props: { visible: boolean }) {
  return (
    <Show when={props.visible}>
      <div class="size-7 shrink-0" aria-hidden />
    </Show>
  )
}
