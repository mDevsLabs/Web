/** @jsxImportSource @opentui/solid */
import { DialogSessionRename } from "../../component/dialog-session-rename"
import { getSlashAliases } from "../../util/slash-aliases"
import { viewerMedia } from "../../component/media/model"
import { appendToSessionPrompt, clearRestoredSessionPrompt } from "../../component/prompt/draft-stash"
import { nextThinkingMode } from "../../context/thinking"
import { DialogExportOptions } from "../../ui/dialog-export-options"
import { DialogExportResult } from "../../ui/dialog-export-result"
import { errorMessage } from "../../util/error"
import { DialogFork } from "./dialog-fork"
import { DialogTimeline } from "./dialog-timeline"
import { formatSessionTranscript } from "./parse"
import { type SessionMessageUser } from "@mdevs/mai-client"
import { EOL, tmpdir } from "node:os"
import path from "node:path"
import { batch, createMemo } from "solid-js"

import { TRANSCRIPT_BACKFILL_CHUNK } from "./constants"

export function createSessionCommands(ctx: any) {
  const {
    renderer,
    dialog,
    data,
    route,
    sessionID,
    client,
    navigate,
    local,
    media,
    clipboard,
    paths,
    toast,
    configState,
    setComposer,
    composer,
    getScroll,
    moveTranscript,
    toBottom,
    clearMessageNavigation,
    afterLayout,
    isWindowPending,
    firstJump,
    setFirstJump,
    hiddenRows,
    visibleRowsEnd,
    setHiddenRows,
    setVisibleRowsEnd,
    hidden,
    visibleEnd,
    prependHistory,
    rows,
    updateAwayFromBottom,
    messagesBeforeRevert,
    pendingDeliveries,
    queuedPrompts,
    undoPending,
    restorePrompt,
    openQueuedPrompts,
    jumpToMessage,
    prompt,
    findEnabled,
    setFindOpen,
    setFindFocus,
    gallery,
    session,
    scrollToMessage,
    openingTab,
    verbosity,
    groupExploration,
    thinkingMode,
    showScrollbar,
    writeExport,
  } = ctx

  const globalCommands = [
    {
      id: "session.page.up",
      title: "Page précédente",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(-getScroll().height / 2),
    },
    {
      id: "session.page.down",
      title: "Page suivante",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(getScroll().height / 2),
    },
    {
      id: "session.line.up",
      title: "Ligne précédente",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(-1),
    },
    {
      id: "session.line.down",
      title: "Ligne suivante",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(1),
    },
    {
      id: "session.half.page.up",
      title: "Demi-page précédente",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(-getScroll().height / 4),
    },
    {
      id: "session.half.page.down",
      title: "Demi-page suivante",
      group: "Session",
      palette: undefined,
      run: () => moveTranscript(getScroll().height / 4),
    },
  ]

  const baseAndUnfocusedCommands = [
    {
      id: "session.first",
      title: "Premier message",
      group: "Session",
      palette: undefined,
      run: () => {
        if (firstJump()) return
        clearMessageNavigation()
        const request = new AbortController()
        const cancel = () => request.abort()
        setFirstJump(() => cancel)
        const start = () => {
          if (firstJump() !== cancel || getScroll().isDestroyed) return
          if (isWindowPending()) return afterLayout(start)
          const previous = { start: hiddenRows(), end: visibleRowsEnd() }
          const restore = () => {
            cancel()
            batch(() => {
              setHiddenRows(previous.start)
              setVisibleRowsEnd(previous.end)
            })
          }
          const commit = () => {
            if (firstJump() !== restore || getScroll().isDestroyed) return
            getScroll().stickyScroll = false
            batch(() => {
              setHiddenRows(0)
              setVisibleRowsEnd(TRANSCRIPT_BACKFILL_CHUNK)
              setFirstJump(() => cancel)
            })
          }
          // Pin both ends until the head budget commits in the same batch as history.
          batch(() => {
            setFirstJump(() => restore)
            setHiddenRows(hidden())
            setVisibleRowsEnd(visibleEnd())
          })
          void data.session.message
            .loadMore(route.sessionID, {
              all: true,
              signal: request.signal,
              beforePublish: commit,
            })
            .then(
              () => {
                commit()
                if (firstJump() !== cancel || getScroll().isDestroyed) return
                if (rows.length <= TRANSCRIPT_BACKFILL_CHUNK) setVisibleRowsEnd(undefined)
                getScroll().scrollTo(0)
                afterLayout(() => {
                  if (firstJump() !== cancel) return
                  getScroll().scrollTo(0)
                  setFirstJump(undefined)
                  updateAwayFromBottom()
                })
              },
              (error: unknown) => {
                if (firstJump() !== restore || getScroll().isDestroyed) return
                clearMessageNavigation()
                toast.error(error)
                updateAwayFromBottom()
              },
            )
        }
        prependHistory.after(start)
        dialog.clear()
      },
    },
    {
      id: "session.last",
      title: "Dernier message",
      group: "Session",
      palette: undefined,
      run: () => {
        toBottom()
        dialog.clear()
      },
    },
  ]

  const baseCommands = createMemo(() => [
    {
      title: "Renommer la session",
      id: "session.rename",
      group: "Session",
      slash: { name: "rename", aliases: [...getSlashAliases("rename")], arguments: true as const },
      run: (input?: string) => {
        if (input === undefined) return DialogSessionRename.show(dialog, route.sessionID, session()?.title)
        const title = input.trim()
        void (
          title
            ? client.api.session.update({ sessionID: route.sessionID, title })
            : data.session.title.generate(route.sessionID)
        ).catch((error: unknown) => toast.error(error))
      },
    },
    {
      title: "Aller au message",
      id: "session.timeline",
      group: "Session",
      slash: { name: "timeline", aliases: [...getSlashAliases("timeline")] },
      run: () => {
        dialog.replace(() => <DialogTimeline sessionID={route.sessionID} onMove={jumpToMessage} />)
      },
    },
    {
      title: "Rechercher dans la session",
      id: "session.find",
      group: "Session",
      enabled: findEnabled() && !!prompt(),
      slash: { name: "find", aliases: [...getSlashAliases("find")] },
      run: () => {
        dialog.clear()
        batch(() => {
          setFindOpen(true)
          setFindFocus((count: number) => count + 1)
        })
      },
    },
    {
      title: "Dupliquer la session",
      id: "session.fork",
      group: "Session",
      slash: { name: "fork", aliases: [...getSlashAliases("fork")] },
      run: () => {
        dialog.replace(() => (
          <DialogFork
            sessionID={route.sessionID}
            onMove={(messageID) => {
              if (!messageID) return
              jumpToMessage(messageID)
            }}
          />
        ))
      },
    },
    {
      title: "Compacter la session",
      id: "session.compact",
      group: "Session",
      slash: {
        name: "compact",
        aliases: [...getSlashAliases("compact")],
      },
      run: () => {
        const selection = local.model.current()
        void data.session
          .compact({
            sessionID: route.sessionID,
            model: selection
              ? {
                  providerID: selection.providerID,
                  id: selection.modelID,
                  variant: local.model.variant.current(),
                }
              : undefined,
          })
          .catch((error: unknown) => toast.show({ message: errorMessage(error), variant: "error" }))
        dialog.clear()
      },
    },
    {
      title: "Annuler le message précédent",
      id: "session.undo",
      group: "Session",
      slash: { name: "undo", aliases: [...getSlashAliases("undo")] },
      run: () => {
        const message = messagesBeforeRevert().findLast(
          (message: any): message is SessionMessageUser => message.type === "user" && !!message.text.trim(),
        )
        if (!message) {
          toast.show({ message: "Rien à annuler", variant: "error", duration: 3000 })
          dialog.clear()
          return
        }
        const undo = pendingDeliveries().has(message.id)
          ? undoPending(message.id, message)
          : (async () => {
              const restored = await restorePrompt(message)
              await client.api.session.interrupt({ sessionID })
              await client.api.experimental.session.wait({ sessionID })
              await client.api.session.revert.stage({ sessionID, messageID: message.id })
              appendToSessionPrompt(sessionID, restored, renderer.widthMethod)
            })()
        void undo.catch((error: unknown) =>
          toast.show({ message: errorMessage(error), variant: "error", duration: 5000 }),
        )
        dialog.clear()
      },
    },
    {
      title: "Rétablir",
      id: "session.redo",
      group: "Session",
      enabled: !!session()?.revert?.messageID,
      slash: { name: "redo", aliases: [...getSlashAliases("redo")] },
      run: () => {
        void (async () => {
          const error = await client.api.session.revert.clear({ sessionID }).then(
            () => undefined,
            (error: unknown) => error,
          )
          if (error) toast.show({ message: errorMessage(error), variant: "error", duration: 5000 })
          if (!error) clearRestoredSessionPrompt(sessionID, renderer.widthMethod)
          dialog.clear()
        })()
      },
    },
    {
      title: (() => {
        const next = nextThinkingMode(thinkingMode())
        if (next === "hide") return "Masquer la réflexion"
        return "Afficher la réflexion"
      })(),
      id: "session.toggle.thinking",
      group: "Session",
      palette: undefined,
      run: () => {
        void configState
          .update((draft: any) => {
            draft.session = { ...draft.session, thinking: nextThinkingMode(thinkingMode()) }
          })
          .catch(toast.error)
        dialog.clear()
      },
    },
    {
      title: "Afficher/masquer la barre de défilement",
      id: "session.toggle.scrollbar",
      group: "Session",
      palette: undefined,
      run: () => {
        void configState
          .update((draft: any) => {
            draft.session = { ...draft.session, scrollbar: !showScrollbar() }
          })
          .catch(toast.error)
        dialog.clear()
      },
    },
    {
      title: groupExploration() ? "Afficher les appels d’outils séparément" : "Regrouper les appels d’outils liés",
      id: "session.toggle.exploration_grouping",
      group: "Session",
      palette: undefined,
      run: () => {
        void configState
          .update((draft: any) => {
            draft.session = { ...draft.session, grouping: groupExploration() ? "none" : "auto" }
          })
          .catch(toast.error)
        dialog.clear()
      },
    },
    {
      title: `Verbosité : ${verbosity() === "low" ? "Faible" : verbosity() === "medium" ? "Moyenne" : "Élevée"}`,
      id: "session.verbosity.cycle",
      group: "Session",
      run: () => {
        const levels = ["low", "medium", "high"] as const
        const next = levels[(levels.indexOf(verbosity()) + 1) % levels.length]
        void configState
          .update((draft: any) => {
            draft.session = { ...draft.session, verbosity: next }
          })
          .catch(toast.error)
        dialog.clear()
      },
    },
    {
      title: "Aller au dernier message utilisateur",
      id: "session.messages_last_user",
      group: "Session",
      palette: undefined,
      run: () => {
        const messages = data.session.message.list(route.sessionID)
        if (!messages?.length) return

        // Find the most recent user message with non-ignored, non-synthetic text parts
        for (let i = messages.length - 1; i >= 0; i--) {
          const message = messages[i]
          if (message?.type !== "user" || !message.text.trim()) continue
          jumpToMessage(message.id)
          break
        }
      },
    },
    {
      title: "Message suivant",
      id: "session.message.next",
      group: "Session",
      palette: undefined,
      run: () => scrollToMessage("next", dialog),
    },
    {
      title: "Message précédent",
      id: "session.message.previous",
      group: "Session",
      palette: undefined,
      run: () => scrollToMessage("prev", dialog),
    },
    {
      title: "Message utilisateur suivant",
      id: "session.message.user.next",
      group: "Session",
      palette: undefined,
      run: () => scrollToMessage("next", dialog, true),
    },
    {
      title: "Message utilisateur précédent",
      id: "session.message.user.previous",
      group: "Session",
      palette: undefined,
      run: () => scrollToMessage("prev", dialog, true),
    },
    {
      title: "Copier le dernier message de l’assistant",
      id: "messages.copy",
      group: "Session",
      slash: {
        name: "copy",
        aliases: [...getSlashAliases("copy")],
      },
      run: () => {
        const lastAssistantMessage = messagesBeforeRevert().findLast(
          (msg: any) =>
            msg.type === "assistant" ||
            (msg.type === "compaction" && msg.status === "completed" && msg.summary.trim() !== ""),
        )
        if (!lastAssistantMessage) {
          toast.show({ message: "Aucun message de l’assistant trouvé", variant: "error" })
          dialog.clear()
          return
        }

        const text =
          lastAssistantMessage.type === "assistant"
            ? lastAssistantMessage.content
                .filter((part: any) => part.type === "text")
                .map((part: any) => part.text)
                .join("\n")
                .trim()
            : lastAssistantMessage.type === "compaction" && lastAssistantMessage.status === "completed"
              ? lastAssistantMessage.summary.trim()
              : ""
        if (!text) {
          toast.show({
            message: "Aucun contenu texte dans le dernier message de l’assistant",
            variant: "error",
          })
          dialog.clear()
          return
        }

        clipboard
          .write(text)
          .then(() => toast.show({ message: "Message copié dans le presse-papiers !", variant: "success" }))
          .catch(() => toast.show({ message: "Impossible de copier dans le presse-papiers", variant: "error" }))
        dialog.clear()
      },
    },
    {
      title: "Copier l’ID de session",
      id: "session.copy.id",
      group: "Session",
      run: () => {
        clipboard
          .write(route.sessionID)
          .then(() => toast.show({ message: "ID de session copié dans le presse-papiers !", variant: "success" }))
          .catch(() => toast.show({ message: "Impossible de copier l’ID de session", variant: "error" }))
        dialog.clear()
      },
    },
    {
      title: "Copier la transcription de la session",
      id: "session.copy",
      group: "Session",
      run: async () => {
        try {
          const sessionData = session()
          if (!sessionData) return
          const transcript = await client.api.experimental.session.export({ sessionID: sessionData.id })
          const content = formatSessionTranscript(transcript.info, transcript.messages, true)
          await clipboard.write(content)
          toast.show({ message: "Transcription copiée dans le presse-papiers !", variant: "success" })
        } catch {
          toast.show({ message: "Impossible de copier la transcription de la session", variant: "error" })
        }
        dialog.clear()
      },
    },
    {
      title: "Exporter la transcription de la session",
      id: "session.export",
      group: "Session",
      slash: {
        name: "export",
        aliases: [...getSlashAliases("export")],
      },
      run: async () => {
        try {
          const sessionData = session()
          if (!sessionData) return

          const options = await DialogExportOptions.show(dialog, true)

          if (options === null) return

          const transcript = await client.api.experimental.session.export({
            sessionID: sessionData.id,
            sanitize: options.format === "json" ? options.sanitize : undefined,
          })
          const content =
            options.format === "markdown"
              ? formatSessionTranscript(transcript.info, transcript.messages, options.thinking, options.tools)
              : JSON.stringify(transcript, null, 2) + EOL

          if (options.action === "copy") {
            await clipboard.write(content)
            dialog.clear()
            toast.show({ message: "Copié dans le presse-papiers", variant: "success" })
            return
          }

          const filepath = path.join(
            options.location === "temp" ? tmpdir() : paths.cwd,
            `session-${crypto.randomUUID()}.${options.format === "markdown" ? "md" : "json"}`,
          )
          await writeExport(filepath, content)
          await DialogExportResult.show(dialog, filepath)
        } catch {
          toast.show({ message: "Impossible d’exporter la session", variant: "error" })
        }
        dialog.clear()
      },
    },
    {
      title: "Mettre les outils bloquants en arrière-plan",
      id: "session.background",
      group: "Session",
      palette: undefined,
      run: () => {
        void client.api.session.background({ sessionID: route.sessionID })
        dialog.clear()
      },
    },
    {
      title: "Afficher/masquer le sélecteur de sous-agents",
      id: "session.child.first",
      group: "Session",
      run: (tab?: string) => {
        if (tab === "shell" || tab === "subagents" || tab === "scripts") setComposer({ open: true, tab })
        else if (composer.open || session()?.parentID) setComposer("open", false)
        else setComposer({ open: true, tab: openingTab() })
        dialog.clear()
      },
    },
    {
      title: "Voir les médias",
      id: "session.media.view",
      group: "Session",
      enabled: gallery().length > 0,
      run: () => {
        dialog.clear()
        const view = viewerMedia(gallery())
        media.openViewer(view.items, view.index)
      },
    },
    {
      title: "Voir les invites en file",
      id: "session.queued_prompts",
      group: "Prompt",
      enabled: queuedPrompts().length > 0,
      run: openQueuedPrompts,
    },
    {
      title: "Aller à la session parente",
      id: "session.parent",
      group: "Session",
      palette: undefined,
      enabled: !!session()?.parentID,
      run: () => {
        const parentID = session()?.parentID
        if (parentID) {
          navigate({
            type: "session",
            sessionID: parentID,
          })
        }
        dialog.clear()
      },
    },
  ])

  return { globalCommands, baseAndUnfocusedCommands, baseCommands }
}
