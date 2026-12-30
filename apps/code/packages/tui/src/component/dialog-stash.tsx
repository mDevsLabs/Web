import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { createMemo, createSignal } from "solid-js"
import { useToast } from "../ui/toast"
import { Locale } from "../util/locale"
import { Keymap } from "../context/keymap"
import { useTheme } from "../context/theme"
import { usePromptStash, type StashEntry } from "../prompt/stash"

function getRelativeTime(timestamp: number): string {
  const now = Date.now()
  const diff = now - timestamp
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (seconds < 60) return "à l’instant"
  if (minutes < 60) return `il y a ${minutes} min`
  if (hours < 24) return `il y a ${hours} h`
  if (days < 7) return `il y a ${days} j`
  return Locale.datetime(timestamp)
}

// Titre chaque entrée par sa première ligne non vide pour les invites précédées de lignes blanches.
export function stashPreview(input: string, maxLength = 50): string {
  const line = input.split("\n").find((item) => item.trim()) ?? ""
  return Locale.truncate(line.trim(), maxLength)
}

export function DialogStash(props: { onSelect: (entry: StashEntry) => void }) {
  const dialog = useDialog()
  const toast = useToast()
  const stash = usePromptStash()
  const theme = useTheme().surface("dialog")
  const shortcuts = Keymap.useShortcuts()

  const [toDelete, setToDelete] = createSignal<StashEntry>()

  const options = createMemo(() => {
    const entries = stash.list()
    // Show most recent first
    return entries
      .map((entry) => {
        const isDeleting = toDelete() === entry
        const lineCount = (entry.prompt.text.match(/\n/g)?.length ?? 0) + 1
        return {
          title: isDeleting
            ? `Appuyez encore sur ${shortcuts.get("stash.delete")} pour confirmer`
            : stashPreview(entry.prompt.text),
          bg: isDeleting ? theme.background.action.destructive.focused : undefined,
          fg: isDeleting ? theme.text.action.destructive.focused : undefined,
          value: entry,
          description: getRelativeTime(entry.timestamp),
          footer: lineCount > 1 ? `~${lineCount} lignes` : undefined,
        }
      })
      .toReversed()
  })

  return (
    <DialogSelect
      title="Brouillons"
      options={options()}
      onMove={() => {
        setToDelete(undefined)
      }}
      onSelect={async (option) => {
        const entry = await stash.remove(option.value).catch(toast.error)
        if (entry) props.onSelect(entry)
        dialog.clear()
      }}
      actions={[
        {
          command: "stash.delete",
          title: "supprimer",
          onTrigger: (option) => {
            if (toDelete() === option.value) {
              void stash.remove(option.value).catch(toast.error)
              setToDelete(undefined)
              return
            }
            setToDelete(option.value)
          },
        },
      ]}
    />
  )
}
