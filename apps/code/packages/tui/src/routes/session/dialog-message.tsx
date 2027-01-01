import { createMemo } from "solid-js"
import { useRenderer } from "@opentui/solid"
import type { DialogContext } from "../../ui/dialog"
import { useData } from "../../context/data"
import { DialogSelect } from "../../ui/dialog-select"
import { useClipboard } from "../../context/clipboard"
import { useToast } from "../../ui/toast"
import { useClient } from "../../context/client"
import { errorMessage } from "../../util/error"
import { DialogFork } from "./dialog-fork"
import { usePromptRestore } from "../../prompt/restore"
import { appendToSessionPrompt } from "../../component/prompt/draft-stash"

export function DialogMessage(props: { messageID: string; sessionID: string }) {
  const data = useData()
  const clipboard = useClipboard()
  const toast = useToast()
  const client = useClient()
  const renderer = useRenderer()
  const restorePrompt = usePromptRestore()
  const message = createMemo(() => data.session.message.get(props.sessionID, props.messageID))
  const pendingFiles = () => {
    const current = data.session.get(props.sessionID)?.revert
    return Boolean(current?.snapshot && current.files?.length)
  }

  function revert(dialog: DialogContext, files?: false) {
    const value = message()
    const { sessionID, messageID } = props
    // Le compositeur ne change qu’une fois le rétablissement mis en attente.
    void (async () => {
      const restored = value?.type === "user" ? await restorePrompt(value) : undefined
      await client.api.session.revert.stage(
        files === false ? { sessionID, messageID, files: false } : { sessionID, messageID },
      )
      if (restored) appendToSessionPrompt(sessionID, restored, renderer.widthMethod)
    })().catch((error) => toast.show({ message: errorMessage(error), variant: "error", duration: 5000 }))
    dialog.clear()
  }

  return (
    <DialogSelect
      title="Actions sur le message"
      searchInTitle
      titlePlaceholder="Rechercher une action"
      options={[
        {
          title: "Aller à",
          value: "message.jump",
          description: "afficher le message dans la session",
          onSelect: (dialog) => dialog.clear(),
        },
        {
          title: "Rétablir",
          value: "session.revert",
          description: "annuler les messages et modifications de fichiers",
          onSelect: (dialog) => revert(dialog),
        },
        {
          title: "Rétablir (conserver les fichiers)",
          value: "session.revert.keep-files",
          description: pendingFiles() ? "rétablissement de fichiers en attente" : "annuler les messages uniquement",
          onSelect: (dialog) => {
            if (!pendingFiles()) return revert(dialog, false)
            dialog.clear()
            toast.show({
              variant: "warning",
              message:
                "Remplacer le rétablissement en attente restaurerait des fichiers. Envoyez un message ou lancez /redo d’abord.",
            })
          },
        },
        {
          title: "Copier",
          value: "message.copy",
          description: "texte du message dans le presse-papiers",
          onSelect: async (dialog) => {
            const value = message()
            if (!value) return
            const text =
              value.type === "user"
                ? value.text
                : value.type === "assistant"
                  ? value.content
                      .filter((content) => content.type === "text")
                      .map((content) => content.text)
                      .join("\n")
                  : "text" in value
                    ? value.text
                    : ""
            try {
              await clipboard.write(text)
              dialog.clear()
            } catch (error) {
              toast.error(error)
            }
          },
        },
        {
          title: "Dupliquer",
          value: "session.fork",
          description: "créer une nouvelle session",
          onSelect: (dialog) => {
            const value = message()
            if (value?.type !== "user") return
            dialog.replace(() => <DialogFork sessionID={props.sessionID} messageID={props.messageID} />)
          },
        },
      ]}
    />
  )
}
