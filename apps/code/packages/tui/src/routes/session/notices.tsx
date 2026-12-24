// Avis, messages système et docks affichés dans la session.
import { useNewDesigns } from "../../config"
import { useRichMedia } from "../../config/flag"
import { useData } from "../../context/data"
import { useLocal } from "../../context/local"
import { useTheme, useThemes } from "../../context/theme"
import { deduplicateVisibleImages } from "../../prompt/attachment"
import { SplitBorder } from "../../ui/border"
import { useDialog } from "../../ui/dialog"
import { DialogSelect } from "../../ui/dialog-select"
import { clickedLink } from "../../ui/link"
import { Locale } from "../../util/locale"
import { DialogMessage } from "./dialog-message"
import { FindText } from "./find-view"
import { inPart } from "./gallery"
import { SessionMedia } from "./message-parts"
import { use } from "./render-context"
import { ShellDisplay, SessionImages } from "./tools"
import {
  type PromptAttachment,
  type SessionMessageInfo,
  type SessionMessageAssistant,
  type SessionMessageUser,
} from "@mdevs/mai-client"
import { useRenderer } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"

export function ShellMessage(props: { message: Extract<SessionMessageInfo, { type: "shell" }> }) {
  const error = createMemo(() => {
    if (props.message.status === "killed") return "Command cancelled"
    if (props.message.status === "timeout") return "Command timed out"
    if (props.message.exit !== undefined && props.message.exit !== 0)
      return `Command exited with code ${props.message.exit}`
  })

  return (
    <ShellDisplay
      shellID={props.message.shellID}
      command={props.message.command}
      status={props.message.status === "running" ? "running" : "completed"}
      output={props.message.output?.output}
      error={error()}
    />
  )
}

export function UserMessage(props: { message: SessionMessageUser }) {
  const ctx = use()
  const newDesigns = useNewDesigns()
  const richMedia = useRichMedia()
  const data = useData()
  const local = useLocal()
  // Opted-in reads leave stored files as `media:` refs, a PromptAttachment variant the generated message type omits.
  const files = createMemo(() => deduplicateVisibleImages<PromptAttachment>(props.message.files ?? []))
  const skills = createMemo(() => props.message.skills ?? [])
  const images = createMemo(() =>
    files().flatMap((file) =>
      file.mime.startsWith("image/")
        ? [{ uri: "uri" in file ? file.uri : `data:${file.mime};base64,${file.data}` }]
        : [],
    ),
  )
  const themes = useThemes()
  const theme = useTheme()
  const mode = themes.mode
  const [hover, setHover] = createSignal(false)
  const color = createMemo(() => local.agent.color(data.session.get(ctx.sessionID)?.agent ?? "build"))
  const delivery = createMemo(() => ctx.pendingDelivery(props.message.id))
  const dialog = useDialog()
  const renderer = useRenderer()

  const updatePendingSteer = async (action: "queue" | "cancel") => {
    if (await ctx.mutatePending(action, props.message.id)) dialog.clear()
  }

  return (
    <Show when={props.message.text.trim() || files().length || skills().length}>
      <box
        border={["left"]}
        borderColor={delivery() ? theme.border.base : color()}
        customBorderChars={SplitBorder.customBorderChars}
        backgroundColor={theme.background.raised.base}
      >
        <Show when={richMedia()} fallback={<SessionImages images={images()} paddingLeft={2} />}>
          <SessionMedia match={inPart(props.message.id, "file")} paddingLeft={2} />
        </Show>
        <box
          onMouseOver={() => {
            setHover(true)
          }}
          onMouseOut={() => {
            setHover(false)
          }}
          onMouseUp={(event) => {
            if (renderer.getSelection()?.getSelectedText()) return
            // The app opens the clicked link.
            if (clickedLink(renderer, event)) return
            if (delivery() === "steer") {
              dialog.replace(() => (
                <DialogSelect
                  title="Envoi prioritaire en attente"
                  renderFilter={!newDesigns()}
                  options={[
                    { title: "Déplacer dans la file", value: "queue" as const },
                    { title: "Supprimer", value: "cancel" as const },
                  ]}
                  onSelect={(option) => {
                    void updatePendingSteer(option.value)
                  }}
                />
              ))
              return
            }
            // The dialog outlives this row, whose props go stale when a resync drops the message.
            const messageID = props.message.id
            dialog.replace(() => <DialogMessage messageID={messageID} sessionID={ctx.sessionID} />)
          }}
          paddingTop={1}
          paddingBottom={1}
          paddingLeft={2}
          paddingRight={2}
          backgroundColor={hover() ? theme.decrease(theme.background.raised.base) : theme.background.raised.base}
          flexShrink={0}
        >
          <FindText
            part={{ messageID: props.message.id, partID: "message", text: props.message.text }}
            fg={theme.text.base}
          />
          <Show when={skills().length}>
            <box flexDirection="row" paddingTop={1} gap={1} flexWrap="wrap">
              <For each={skills()}>
                {(skill) => (
                  <text fg={theme.text.base}>
                    <span
                      style={{
                        bg: theme.hue.accent[mode() === "light" ? 300 : 200],
                        fg: theme.background.raised.base,
                        bold: true,
                      }}
                    >
                      {" skill "}
                    </span>
                    <span style={{ bg: theme.decrease(theme.background.raised.base), fg: theme.text.muted }}>
                      {` ${skill.name} `}
                    </span>
                  </text>
                )}
              </For>
            </box>
          </Show>
          <Show when={files().length}>
            <box flexDirection="row" paddingTop={1} gap={1} flexWrap="wrap">
              <For each={files()}>
                {(file) => {
                  const label = file.mime === "application/x-directory" ? "dir" : "file"
                  return (
                    <text fg={theme.text.base}>
                      <span
                        style={{
                          bg: theme.hue.accent[mode() === "light" ? 300 : 200],
                          fg: theme.background.raised.base,
                          bold: true,
                        }}
                      >
                        {` ${label} `}
                      </span>
                      <span style={{ bg: theme.decrease(theme.background.raised.base), fg: theme.text.muted }}>
                        {" "}
                        {file.name ?? (file.source.type === "uri" ? file.source.uri : "attachment")}{" "}
                      </span>
                    </text>
                  )
                }}
              </For>
            </box>
          </Show>
        </box>
      </box>
    </Show>
  )
}

export function QueuedPromptDock(props: { prompts: { id: string; text: string }[]; onOpen: () => void }) {
  const theme = useTheme()
  const [hover, setHover] = createSignal(false)
  const next = createMemo(() => props.prompts[0]?.text.replaceAll("\n", " "))

  return (
    <box
      marginBottom={1}
      border={["left"]}
      borderColor={theme.border.base}
      customBorderChars={SplitBorder.customBorderChars}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={props.onOpen}
    >
      <box
        width="100%"
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={2}
        paddingRight={2}
        backgroundColor={hover() ? theme.decrease(theme.background.raised.base) : theme.background.raised.base}
        flexDirection="row"
      >
        <text fg={theme.text.muted} wrapMode="none" truncate flexGrow={1} flexShrink={1} minWidth={0}>
          <span style={{ fg: theme.text.base }}>{props.prompts.length} queued</span>
          <Show when={next()}>{(text) => <> · {text()}</>}</Show>
        </text>
      </box>
    </box>
  )
}

export function freeLimitReset(delay: number | undefined, base: number) {
  if (delay === undefined || !Number.isFinite(delay) || delay < 0 || delay > 7 * 86_400_000 || !Number.isFinite(base))
    return
  const at = base + delay
  if (Number.isNaN(new Date(at).getTime())) return
  const now = Date.now()
  return new Date(at).toDateString() === new Date(now).toDateString() && at - now < 86_400_000
    ? Locale.time(at)
    : Locale.datetime(at)
}

export function FreeLimitNotice(props: { message: Pick<SessionMessageAssistant, "error" | "time"> }) {
  const theme = useTheme()
  const reset = createMemo(() =>
    freeLimitReset(props.message.error?.retryAfterMs, props.message.time.completed ?? props.message.time.created),
  )
  return (
    <box paddingLeft={3} flexDirection="column">
      <text fg={theme.text.muted}>
        Limite d’utilisation mAI atteinte.{reset() ? ` Réinitialisation à ${reset()}.` : ""}
      </text>
      <text fg={theme.text.muted}>
        Compte mAI → <span style={{ fg: theme.text.base }}>/login</span> · Changer de modèle →{" "}
        <span style={{ fg: theme.text.base }}>/models</span>
      </text>
    </box>
  )
}

export function AssistantRetry(props: { retry: SessionMessageAssistant["retry"] }) {
  const theme = useTheme()
  const [seconds, setSeconds] = createSignal(0)
  createEffect(() => {
    const at = props.retry?.at
    if (at === undefined) return
    const update = () => setSeconds(Math.max(0, Math.ceil((at - Date.now()) / 1_000)))
    if (update() === 0) return
    const timer = setInterval(() => {
      if (update() === 0) clearInterval(timer)
    }, 1_000)
    onCleanup(() => clearInterval(timer))
  })
  return (
    <Show when={props.retry}>
      {(retry) => (
        <box paddingLeft={3}>
          <text fg={theme.text.feedback.warning.base}>
            [Attention] {seconds() > 0 ? `Nouvel essai dans ${seconds()} s` : "Nouvel essai imminent"} · tentative{" "}
            {retry().attempt} · {retry().error.message}
          </text>
        </box>
      )}
    </Show>
  )
}
