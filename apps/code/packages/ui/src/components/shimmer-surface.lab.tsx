import { ShimmerSurface } from "./shimmer-surface"

export default {
  title: "UI/ShimmerSurface",
  id: "components-shimmer-surface",
  component: ShimmerSurface,
}

export const Active = {
  render: () => (
    <ShimmerSurface active class="w-80">
      <div class="p-4 text-sm">Exécution en cours sur mAI Code…</div>
    </ShimmerSurface>
  ),
}
