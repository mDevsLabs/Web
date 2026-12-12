import { SavedCommandBar } from "./saved-command-bar"

export default {
  title: "UI/SavedCommandBar",
  id: "components-saved-command-bar",
  component: SavedCommandBar,
}

export const Default = {
  render: () => (
    <SavedCommandBar
      items={[
        { id: "1", label: "Tests unité", command: "bun test", pinned: true },
        { id: "2", label: "Sync amont", command: "git fetch upstream", running: true },
        { id: "3", label: "Typecheck", command: "bun run typecheck" },
      ]}
      onRun={() => undefined}
      onPinToggle={() => undefined}
      onAdd={() => undefined}
    />
  ),
}
