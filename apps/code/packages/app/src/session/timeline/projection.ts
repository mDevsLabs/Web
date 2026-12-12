import { createReactiveTimelineProjection } from "@mdevs/mai-session-ui/timeline/projection"

export { reuseTimelineRows } from "@mdevs/mai-session-ui/timeline/projection"

export function createTimelineProjection(input: Parameters<typeof createReactiveTimelineProjection>[0]) {
  return createReactiveTimelineProjection(input)
}
