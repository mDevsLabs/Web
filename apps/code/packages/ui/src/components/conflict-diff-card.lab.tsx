import { ConflictDiffCard } from "./conflict-diff-card"

export default {
  title: "UI/ConflictDiffCard",
  id: "components-conflict-diff-card",
  component: ConflictDiffCard,
}

export const Conflicted = {
  render: () => (
    <ConflictDiffCard
      filePath="packages/core/src/config/config.ts"
      status="conflicted"
      hunkCount={3}
      mode="split"
      onModeChange={() => undefined}
      onKeepOurs={() => undefined}
      onTakeTheirs={() => undefined}
      onMarkResolved={() => undefined}
      onLaunchAgent={() => undefined}
    />
  ),
}
