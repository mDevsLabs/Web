import { createResource, createSignal, For, Show } from "solid-js"
import { useClient } from "../context/client"
import { useClipboard } from "../context/clipboard"
import { Keymap } from "../context/keymap"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { DialogHeader, DialogLayout, useDialog } from "../ui/dialog"
import { useToast } from "../ui/toast"
import { Spinner } from "./spinner"

/**
 * Dialogue Mode Dev TUI : état upstream, conflits actifs, synchronisation et commandes sauvegardées.
 */
export function DialogDev() {
  const client = useClient()
  const location = useLocation()
  const clipboard = useClipboard()
  const toast = useToast()
  const dialog = useDialog()
  const theme = useTheme()
  const [busy, setBusy] = createSignal(false)
  const [summary, setSummary] = createSignal<string>()

  dialog.setSize("large")

  const dir = () => location.current?.directory ?? process.cwd()

  const [devData, { refetch }] = createResource(
    () => dir(),
    async (directory) => {
      const [status, commands, prompt] = await Promise.all([
        client.api.devTools.upstream.status({ location: { directory } }),
        client.api.devTools.commands.list({ location: { directory } }),
        client.api.devTools.upstream.prompt({ location: { directory } }),
      ])
      return { status, commands, prompt: prompt.prompt }
    },
  )

  const syncUpstream = async (dryRun: boolean) => {
    if (busy()) return
    setBusy(true)
    try {
      const res = await client.api.devTools.upstream.pull({
        location: { directory: dir() },
        dryRun,
      })
      setSummary(res.summary)
      await refetch()
      toast.show({
        message: res.summary,
        variant: res.status === "conflicted" ? "warning" : "info",
      })
    } catch (error) {
      toast.error(error)
    } finally {
      setBusy(false)
    }
  }

  const copyPrompt = async () => {
    const prompt = devData()?.prompt
    if (!prompt) return
    await clipboard
      .write(prompt)
      .then(() => toast.show({ message: "Prompt de conflits IA copié", variant: "info" }))
      .catch(toast.error)
  }

  Keymap.createLayer(() => ({
    mode: "modal",
    commands: [
      { bind: "p", title: "Pull upstream", group: "Mode Dev", run: () => void syncUpstream(false) },
      { bind: "d", title: "Prévisualiser upstream", group: "Mode Dev", run: () => void syncUpstream(true) },
      { bind: "c", title: "Copier le prompt IA", group: "Mode Dev", run: () => void copyPrompt() },
    ],
  }))

  return (
    <DialogLayout
      header={<DialogHeader title="Mode Dev mAI Code" description="Synchronisation upstream, conflits et commandes" />}
      footer={{
        actions: {
          primary: [
            { title: "pull upstream", key: "p", onTrigger: () => void syncUpstream(false) },
            { title: "prévisualiser", key: "d", onTrigger: () => void syncUpstream(true) },
            { title: "copier prompt", key: "c", onTrigger: () => void copyPrompt() },
          ],
        },
      }}
    >
      <Show when={busy() || devData.loading}>
        <Spinner color={theme.text.muted}>Synchronisation avec le serveur…</Spinner>
      </Show>
      <Show when={summary()}>
        {(msg) => <text fg={theme.text.action.primary.base}>{msg()}</text>}
      </Show>
      <Show when={devData()}>
        {(data) => (
          <box flexDirection="column" gap={1}>
            <text fg={theme.text.base}>
              Branche : {data().status.branch} · Amont : {data().status.upstreamRemote}/
              {data().status.upstreamBranch} ({data().status.upstreamTag ?? "dev"})
            </text>
            <text fg={data().status.conflicts.length > 0 ? theme.text.feedback.warning.base : theme.text.muted}>
              Conflits : {data().status.conflicts.length} · Retard : {data().status.behind} commit(s)
            </text>
            <Show when={data().status.conflicts.length > 0}>
              <box flexDirection="column">
                <text fg={theme.text.feedback.error.base}>Fichiers en conflit :</text>
                <For each={data().status.conflicts.slice(0, 6)}>
                  {(file) => (
                    <text fg={theme.text.base}>
                      {"  • "}
                      {file.path} ({file.hunks.length} bloc(s))
                    </text>
                  )}
                </For>
              </box>
            </Show>
            <box flexDirection="column">
              <text fg={theme.text.muted}>Commandes sauvegardées :</text>
              <For each={data().commands.slice(0, 5)}>
                {(cmd) => (
                  <text fg={theme.text.base}>
                    {cmd.pinned ? "★ " : "  "}
                    {cmd.label} — {cmd.command}
                  </text>
                )}
              </For>
            </box>
          </box>
        )}
      </Show>
    </DialogLayout>
  )
}
