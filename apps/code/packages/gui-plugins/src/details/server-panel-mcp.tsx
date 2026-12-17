import { Button } from "@mdevs/mai-ui/button"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@mdevs/mai-ui/dialog"
import { ErrorDetails } from "@mdevs/mai-ui/error-details"
import { Loader } from "@mdevs/mai-ui/loader"
import { createMcpSignIn, type McpSignInFailure } from "@mdevs/mai-ui/mcp-sign-in"
import { RedirectPasteForm } from "@mdevs/mai-ui/redirect-paste"
import { showToast } from "@mdevs/mai-ui/toast"
import { createMemo, createSignal, onCleanup, Show, untrack } from "solid-js"
import { createKeyed, usePlugin, type ServerRef } from "@mdevs/mai-plugin/gui"
import {
  initialMcpState,
  mcpDialogView,
  transitionMcp,
  type McpEffect,
  type McpEvent,
  type McpServerStatus,
  type McpState,
} from "./mcp-machine"

export type McpController = {
  readonly state: () => McpState
  dispatch: (event: McpEvent) => void
  /** Reports that an error dialog closed, by the user or by the controller. */
  dismiss: (attempt: number) => void
}

/**
 * The plugin instance's MCP controllers, by server and directory, so a popover or drawer that mounts again finds the
 * toggles and the error dialog the previous one left running.
 */
export type McpControllers = Map<string, McpController>

// The controller for the server and directory, shared with every other mount and the error dialog, for as long as
// this mount lives.
export function useMcpController(controllers: McpControllers, server: ServerRef, directory: string) {
  const key = JSON.stringify([server.id, directory])
  const current = controllers.get(key)

  const mcp =
    current && untrack(current.state).status !== "disposed"
      ? current
      : createMcpController(server, directory, () => {
          if (controllers.get(key) === mcp) controllers.delete(key)
        })

  controllers.set(key, mcp)
  mcp.dispatch({ type: "mounted" })
  onCleanup(() => mcp.dispatch({ type: "unmounted" }))

  return mcp
}

// Connects, disconnects, or starts sign-in for one server's MCPs in one directory, like the app's MCP toggle, and shows
// their errors. It ends once no popover lists it, no toggle runs and no error dialog shows, or with the plugin.
export function createMcpController(server: ServerRef, directory: string, release: () => void): McpController {
  const ctx = usePlugin()
  const [mcpState, setMcpState] = createSignal<McpState>(initialMcpState)
  const runs = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()
  const dialogs = new Map<number, { close: () => void }>()
  const dispose = () => dispatch({ type: "disposed" })

  const dispatch = (event: McpEvent) => {
    const previous = untrack(mcpState)
    const next = transitionMcp(previous, event)

    if (next.state !== previous) setMcpState(next.state)

    if (next.state.status === "disposed" && previous.status !== "disposed") {
      ctx.signal.removeEventListener("abort", dispose)
      release()
    }

    next.effects.forEach(run)
  }

  const mcp: McpController = {
    state: mcpState,
    dispatch,
    dismiss: (attempt) => {
      dialogs.delete(attempt)
      dispatch({ type: "error.dismissed", attempt })
    },
  }

  const run = (effect: McpEffect) => {
    if (effect.type === "run-toggle") {
      const name = effect.name
      const attempt = effect.attempt
      const controller = new AbortController()

      runs.set(attempt, {
        controller,
        timer: setTimeout(() => dispatch({ type: "toggle.timed-out", name, attempt }), effect.timeoutMs),
      })
      void toggle(effect, controller.signal).then(dispatch, (error) =>
        dispatch({
          type: "toggle.failed",
          name,
          attempt,
          error: error instanceof Error ? error.message : String(error),
          server: false,
        }),
      )

      return
    }

    if (effect.type === "abort-toggle") {
      const handle = runs.get(effect.attempt)
      runs.delete(effect.attempt)
      clearTimeout(handle?.timer)
      handle?.controller.abort()

      return
    }

    if (effect.type === "open-external") return ctx.system.openExternal(effect.url)

    if (effect.type === "open-sign-in") {
      const signIn = effect.signIn
      const ref = { directory }

      ctx.dialogs.open((dialog) => (
        <McpSignInDialog
          server={server}
          name={effect.name}
          integrationID={signIn.integrationID}
          attemptID={signIn.attemptID}
          url={signIn.url}
          lifetime={signIn.lifetime}
          directory={directory}
          onSync={async () => {
            const latest = server.data
            latest.location.mcp.server.invalidate(ref)
            latest.location.mcp.resource.invalidate(ref)
            await Promise.all([latest.location.mcp.server.sync(ref), latest.location.mcp.resource.sync(ref)])
          }}
          onClose={() => dialog.close()}
        />
      ))

      return
    }

    if (effect.type === "open-dialog") {
      dialogs.set(
        effect.attempt,
        ctx.dialogs.open(() => (
          <McpErrorDialog mcp={mcp} attempt={effect.attempt} name={effect.name} server={server} directory={directory} />
        )),
      )

      return
    }

    if (effect.type === "close-dialog") {
      const handle = dialogs.get(effect.attempt)
      dialogs.delete(effect.attempt)
      handle?.close()

      return
    }

    showToast({
      variant: "error",
      title: ctx.t("common.requestFailed"),
      description: effect.type === "toast-failed" ? effect.message : ctx.t("mcp.timedOut", { name: effect.name }),
    })
  }

  const toggle = async (effect: Extract<McpEffect, { type: "run-toggle" }>, signal: AbortSignal): Promise<McpEvent> => {
    const client = server.client
    const source = server.data
    const ref = { directory }
    const name = effect.name
    const attempt = effect.attempt
    const found = (await client.mcp.list({ location: ref }, { signal })).data.find((item) => item.name === name)

    if (!found) return { type: "toggle.succeeded", name, attempt }

    if (!effect.enabled) await client.experimental.mcp.disconnect({ server: name, location: ref }, { signal })

    if (effect.enabled && found.status.status !== "needs_auth")
      await client.experimental.mcp.connect({ server: name, location: ref }, { signal })

    source.location.mcp.server.invalidate(ref)
    await source.location.mcp.server.sync(ref)
    const current = source.location.mcp.server.list(ref)?.find((item) => item.name === name)
    const integrationID = current?.integrationID

    if (effect.enabled && current?.status.status === "needs_auth" && integrationID) {
      const integration = await client.integration.get({ integrationID, location: ref }, { signal })
      const method = integration.data?.methods.find((item) => item.type === "oauth" && !item.form?.length)

      if (method?.type !== "oauth") throw new Error(ctx.t("mcp.interactiveAuth", { name }))

      const started = await client.integration.oauth.connect(
        { integrationID, methodID: method.id, location: ref },
        { signal },
      )

      dispatch({
        type: "toggle.authorizing",
        name,
        attempt,
        url: started.data.url,
        signIn: started.data.paste
          ? {
              integrationID,
              attemptID: started.data.attemptID,
              url: started.data.url,
              lifetime: started.data.time.expires - started.data.time.created,
            }
          : undefined,
      })
    }

    source.location.mcp.resource.invalidate(ref)
    await source.location.mcp.resource.sync(ref)
    // A successful HTTP response can still leave the MCP connection in a failed state.
    const status = current?.status

    if (status?.status === "failed") return { type: "toggle.failed", name, attempt, error: status.error, server: true }

    return { type: "toggle.succeeded", name, attempt }
  }

  // The plugin's end ends the toggles and dialogs that outlived the popover.
  ctx.signal.addEventListener("abort", dispose, { once: true })

  return mcp
}

// The MCPs dialog's error view, for a server the popover lists. Its controller outlives the popover that opened it.
export function McpErrorDialog(props: {
  mcp: McpController
  attempt: number
  name: string
  server: ServerRef
  directory: string
}) {
  const ctx = usePlugin()
  const list = () => props.server.data.location.mcp.server.list({ directory: props.directory })
  const status = () => list()?.find((item) => item.name === props.name)?.status
  const view = createMemo(() => mcpDialogView(props.mcp.state(), props.attempt, status()?.status))

  // Follows the server's status, which changes here and anywhere else: a reconnect or a removal closes the dialog, and
  // a new failure replaces its error.
  createKeyed(
    () => ({ loaded: list() !== undefined, status: status() }),
    (synced) =>
      props.mcp.dispatch({
        type: "server.synced",
        attempt: props.attempt,
        loaded: synced.loaded,
        status: synced.status,
      }),
    {
      equals: (previous, next) =>
        previous.loaded === next.loaded &&
        previous.status?.status === next.status?.status &&
        statusError(previous.status) === statusError(next.status),
    },
  )
  onCleanup(() => props.mcp.dismiss(props.attempt))

  const toggle = (enabled: boolean) =>
    props.mcp.dispatch({ type: "toggle.requested", name: props.name, enabled, status: status()?.status })

  const copy = (name: string, error: string) =>
    void ctx.system.copy(ctx.t("mcp.error.details", { name, error })).then(
      () => props.mcp.dispatch({ type: "error.copied", attempt: props.attempt, error }),
      (cause) =>
        showToast({
          variant: "error",
          title: ctx.t("mcp.error.copyFailed"),
          description: cause instanceof Error ? cause.message : String(cause),
        }),
    )

  return (
    <Show when={view()}>
      {(current) => (
        <Dialog class="session-mcp-error">
          <DialogHeader>
            <DialogTitleGroup
              title={
                <span dir="auto" class="[overflow-wrap:anywhere]">
                  {current().name}
                </span>
              }
              description={ctx.t("mcp.error.status")}
            />
          </DialogHeader>
          <DialogBody class="session-mcp-error-body">
            <ErrorDetails error={current().error}>
              <Button
                class="error-details-copy"
                variant="ghost-muted"
                icon={current().copied ? "check" : "copy"}
                onClick={() => copy(current().name, current().error)}
              >
                {ctx.t(current().copied ? "common.copied" : "mcp.error.copy")}
              </Button>
              <Button variant="ghost" disabled={current().busy} onClick={() => toggle(false)}>
                {ctx.t("mcp.error.disable")}
              </Button>
              <Button variant="neutral" disabled={current().busy} onClick={() => toggle(true)}>
                {ctx.t("common.retry")}
              </Button>
            </ErrorDetails>
          </DialogBody>
        </Dialog>
      )}
    </Show>
  )
}

export function statusError(status: McpServerStatus | undefined) {
  return status?.status === "failed" || status?.status === "needs_auth" ? status.error : undefined
}

// Waits for an MCP sign-in that also accepts the redirect URL pasted from the browser, for when the browser cannot
// reach the machine running the server (SSH, a remote desktop connection, a container). Like the app's MCPs dialog.
export function McpSignInDialog(props: {
  server: ServerRef
  name: string
  integrationID: string
  attemptID: string
  url: string
  /** The attempt's lifetime in milliseconds, from the server's `time`; the two clocks may disagree. */
  lifetime: number
  directory: string
  /** Reloads the MCP server and resource lists once the sign-in succeeded. */
  onSync: () => Promise<void>
  onClose: () => void
}) {
  const ctx = usePlugin()

  const attempt = () => ({
    integrationID: props.integrationID,
    attemptID: props.attemptID,
    location: { directory: props.directory },
  })

  // Reads the server's client on every call, so a restarted server's new client answers.
  const signIn = createMcpSignIn({
    url: props.url,
    lifetime: props.lifetime,
    status: (signal) =>
      props.server.client.integration.oauth.status(attempt(), { signal }).then((response) => response.data),
    complete: (code, signal) => props.server.client.integration.oauth.complete({ ...attempt(), code }, { signal }),
    cancel: () => props.server.client.integration.oauth.cancel(attempt()),
    sync: props.onSync,
    openExternal: (url) => ctx.system.openExternal(url),
    close: props.onClose,
    message: (error) => error.message,
  })

  const view = signIn.view
  const dispatch = signIn.dispatch

  const failure = (value: McpSignInFailure) => {
    if (value.type === "auth-expired") return ctx.t("mcp.signIn.failed", { error: ctx.t("mcp.signIn.expired") })

    if (value.type === "auth-failed") return ctx.t("mcp.signIn.failed", { error: value.message })

    if (value.type === "sync-failed") return ctx.t("mcp.signIn.syncFailed", { name: props.name, error: value.message })

    return ctx.t("mcp.timedOut", { name: props.name })
  }

  return (
    <Dialog>
      <DialogHeader>
        <DialogTitleGroup title={ctx.t("mcp.signIn.open", { name: props.name })} />
      </DialogHeader>
      <DialogBody>
        <div class="flex flex-col gap-5 px-3 pb-3 text-[13px] font-[440] leading-5 tracking-[-0.04px] text-v2-text-text-muted">
          <div>{ctx.t("mcp.signIn.description", { name: props.name })}</div>
          <Show
            when={view().failure}
            fallback={
              <div class="flex items-center gap-2">
                <Loader class="size-4 shrink-0 text-v2-icon-icon-muted" />
                <span>{ctx.t("mcp.signIn.waiting")}</span>
              </div>
            }
          >
            {(current) => (
              <div role="alert" class="text-v2-state-fg-danger">
                {failure(current())}
              </div>
            )}
          </Show>
          <Show when={view().showOpenBrowser || view().canRetry}>
            <div class="flex flex-wrap items-center gap-2">
              <Show when={view().showOpenBrowser}>
                <Button variant="neutral" icon="arrow-up-right" onClick={() => dispatch({ type: "browser.open" })}>
                  {ctx.t("mcp.signIn.openBrowser")}
                </Button>
              </Show>
              <Show when={view().canRetry}>
                <Button variant="neutral" onClick={() => dispatch({ type: "retry.requested" })}>
                  {ctx.t("common.retry")}
                </Button>
              </Show>
            </div>
          </Show>
          <Show when={view().showForm}>
            <RedirectPasteForm
              value={view().value}
              error={view().entryError}
              locked={view().locked}
              submitting={view().submitting}
              autofocus
              onInput={(value) => dispatch({ type: "paste.changed", value })}
              onSubmit={() => dispatch({ type: "paste.submitted" })}
            />
          </Show>
        </div>
      </DialogBody>
    </Dialog>
  )
}
