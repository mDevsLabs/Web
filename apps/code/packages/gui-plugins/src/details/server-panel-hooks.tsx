import type { PluginInfo } from "@mdevs/mai-client"
import { Button } from "@mdevs/mai-ui/button"
import { Icon } from "@mdevs/mai-ui/icon"
import { Switch } from "@mdevs/mai-ui/switch"
import { showToast } from "@mdevs/mai-ui/toast"
import { Tooltip } from "@mdevs/mai-ui/tooltip"
import { TruncatedText } from "@mdevs/mai-ui/truncated-text"
import {
  createMemo,
  createSignal,
  For,
  Index,
  onCleanup,
  Show,
  untrack,
  type Accessor,
  type Component,
  type JSX,
} from "solid-js"
import { createKeyed, usePlugin, type MountedSession } from "@mdevs/mai-plugin/gui"
import { globalConfigDirectory, serviceConfigFile } from "./config-file"
import { builtinContext } from "@mdevs/mai-plugin/gui/builtin"
import {
  configActionView,
  initialConfigActionState,
  transitionConfigAction,
  type ConfigActionEffect,
  type ConfigActionEvent,
  type ConfigActionState,
} from "./config-action-machine"
import { type Service } from "./flyout-machine"
import { mcpRowView } from "./mcp-machine"
import {
  initialServiceLoadState,
  serviceLoadView,
  transitionServiceLoad,
  type ServiceLoadEffect,
  type ServiceLoadEvent,
  type ServiceLoadState,
  type ServiceLoadView,
} from "./service-load-machine"

import { type McpControllers, useMcpController } from "./server-panel-mcp"
export const services = [
  { type: "mcp", icon: "mcp", label: "mcp" },
  { type: "plugins", icon: "cube", label: "plugins" },
  { type: "skills", icon: "post-skill", label: "skills" },
] as const satisfies readonly { type: Service; icon: string; label: string }[]

export type ServiceProps = {
  session: MountedSession
  directory: string
  shown: boolean
  /** Closes the details popover, once an action opened something beside it. */
  onClose?: () => void
}

/** One service's list: its load state, what its row summarises, and the list itself. */
export type ServiceSource = {
  readonly view: ServiceLoadView<unknown>
  readonly count: number
  readonly failed: boolean
  /** Loads the list again when it opens; joins a load that runs. */
  refresh: () => void
  retry: () => void
  Body: Component
  /** The actions under the list, outside its scroll box so they stay in view. */
  Footer: Component
}

export function useMcp(props: ServiceProps, controllers: McpControllers, close: () => void): ServiceSource {
  const ctx = usePlugin()
  const data = () => props.session.server.data
  const mcp = useMcpController(controllers, props.session.server, props.directory)

  const list = () => data().location.mcp.server.list({ directory: props.directory })

  // The list lives in the server's data store; the machine tracks only whether it loaded.
  const load = useServiceLoad(props, {
    cached: () => (list() === undefined ? undefined : true),
    retain: false,
    task: async () => {
      const current = data()
      const directory = props.directory

      current.location.mcp.server.invalidate({ directory })
      await current.location.mcp.server.sync({ directory })

      return true
    },
  })

  const servers = createMemo(() => (list() ?? []).toSorted((a, b) => a.name.localeCompare(b.name)))

  return {
    get view() {
      return load.view()
    },
    get count() {
      return servers().length
    },
    get failed() {
      return servers().some((server) => server.status.status === "failed")
    },
    refresh: load.refresh,
    retry: load.retry,
    Body: () => (
      <Show when={servers().length} fallback={<ServiceEmpty title={ctx.t("mcp.empty")} />}>
        <Index each={servers()}>
          {(server) => {
            const enabled = () => server().status.status !== "disabled"
            const view = createMemo(() => mcpRowView(mcp.state(), server().name, server().status.status))
            const pending = () => view().pending
            const busy = () => view().busy

            const failure = () => {
              const status = server().status

              return status.status === "failed" ? status.error : undefined
            }

            const signIn = () => server().status.status === "needs_auth" && !!server().integrationID

            // The dot shows the status; the words stay for assistive technology.
            const label = () => {
              const status = server().status.status

              if (status === "pending") return ctx.t("connecting")

              if (status === "needs_auth") return ctx.t("needsAuth")

              if (status === "failed") return ctx.t("failed")

              return ctx.t(status === "connected" ? "mcp.connected" : "mcp.disabled")
            }

            const change = (value: boolean) =>
              mcp.dispatch({
                type: "toggle.requested",
                name: server().name,
                enabled: value,
                status: server().status.status,
              })

            const showError = () => {
              const error = failure()

              if (error) mcp.dispatch({ type: "error.opened", name: server().name, error })
            }

            const follow = () => {
              if (failure()) return showError()
              change(server().status.status === "needs_auth" || !enabled())
            }

            return (
              <div
                class="session-mcp-row"
                data-status={server().status.status}
                data-disabled={pending() || undefined}
                onClick={follow}
              >
                <span class="session-mcp-name">
                  <StatusDot
                    status={server().status.status}
                    error={failure()}
                    label={ctx.t("mcp.error.actionLabel", { name: server().name })}
                    onClick={showError}
                  />
                  <TruncatedText text={server().name} class="session-summary-label" />
                </span>
                <span class="session-mcp-trailing" onClick={(event) => event.stopPropagation()}>
                  <Show
                    when={signIn()}
                    fallback={
                      <Switch
                        checked={enabled()}
                        readOnly={pending()}
                        aria-disabled={pending()}
                        aria-busy={busy()}
                        description={label()}
                        class="[&_[data-slot=switch-description]]:sr-only"
                        onChange={change}
                      >
                        <span class="sr-only">{server().name}</span>
                      </Switch>
                    }
                  >
                    <Button
                      size="small"
                      variant="ghost-muted"
                      class="session-mcp-sign-in"
                      disabled={pending()}
                      aria-busy={busy()}
                      aria-label={ctx.t("mcp.signIn.open", { name: server().name })}
                      onClick={follow}
                    >
                      {ctx.t(busy() ? "mcp.signingIn" : "mcp.signIn")}
                    </Button>
                  </Show>
                </span>
              </div>
            )
          }}
        </Index>
      </Show>
    ),
    Footer: () => (
      <Show when={servers().length} fallback={<ServiceEmptyFooter owner={props} service="mcp" />}>
        <div class="session-service-footer">
          <span class="session-service-config-separator" role="separator" />
          <ServiceConfigLink owner={props} service="mcp" />
          <button
            type="button"
            class="session-service-config"
            onClick={() => {
              close()
              builtinContext(ctx).layout.command("mcp.toggle")
            }}
          >
            <Icon name="mcp" class="shrink-0 text-v2-icon-icon-muted" />
            <span class="min-w-0 truncate">{ctx.t("mcp.manage")}</span>
          </button>
        </div>
      </Show>
    ),
  }
}

export type CatalogItem = {
  readonly name: string
  readonly status: string | undefined
  readonly error: string | undefined
  readonly path: string | undefined
}

export function usePlugins(props: ServiceProps): ServiceSource {
  const load = useServiceLoad(props, {
    cached: () => undefined,
    // Only the machine holds the list, so a new data store keeps it on show while it loads again.
    retain: true,
    task: async (signal) => {
      const result = await props.session.server.client.plugin.list(
        { location: { directory: props.directory } },
        { signal },
      )

      return result.data
        .filter((plugin) => plugin.source.type !== "builtin")
        .map(
          (plugin): CatalogItem => ({
            name: pluginLabel(plugin),
            status: plugin.state.status,
            error: plugin.state.status === "failed" ? plugin.state.error : undefined,
            path: undefined,
          }),
        )
    },
  })

  return useCatalog(props, "plugins", load, () => load.view().value ?? [])
}

export function useSkills(props: ServiceProps): ServiceSource {
  const data = () => props.session.server.data
  const list = () => data().location.skill.list({ directory: props.directory })

  // The list lives in the server's data store; the machine tracks only whether it loaded.
  const load = useServiceLoad(props, {
    cached: () => (list() === undefined ? undefined : true),
    retain: false,
    task: async () => {
      const current = data()
      const directory = props.directory

      current.location.skill.invalidate({ directory })
      await current.location.skill.sync({ directory })

      return true
    },
  })

  return useCatalog(props, "skills", load, () =>
    (list() ?? []).map(
      (skill): CatalogItem => ({ name: skill.name, status: undefined, error: undefined, path: skill.path }),
    ),
  )
}

export function useCatalog(
  props: ServiceProps,
  service: "plugins" | "skills",
  load: ServiceLoad<unknown>,
  items: () => readonly CatalogItem[],
): ServiceSource {
  const ctx = usePlugin()
  const list = createMemo(() => items().toSorted((a, b) => a.name.localeCompare(b.name)))

  createKeyed(
    () => props.session.server.data,
    (current) =>
      onCleanup(
        current.on(service === "plugins" ? "plugin.updated" : "skill.updated", (event) => {
          if (event.location?.directory === props.directory) load.invalidate()
        }),
      ),
  )

  return {
    get view() {
      return load.view()
    },
    refresh: load.refresh,
    retry: load.retry,
    get count() {
      return list().length
    },
    get failed() {
      return list().some((item) => item.status === "failed")
    },
    Body: () => (
      <Show
        when={list().length}
        fallback={<ServiceEmpty title={ctx.t(service === "plugins" ? "plugins.empty" : "skills.empty")} />}
      >
        <For each={list()}>
          {(item) => (
            <Show
              when={item.path}
              fallback={
                <div class="session-service-row" data-status={item.status}>
                  <Show when={item.status}>
                    {(status) => (
                      <>
                        <StatusDot status={status()} error={item.error} />
                        <Show when={status() === "failed"}>
                          <span class="sr-only">{ctx.t("failed")}</span>
                        </Show>
                      </>
                    )}
                  </Show>
                  <TruncatedText text={item.name} class="session-summary-label" />
                </div>
              }
            >
              {(path) => (
                // A skill opens its SKILL.md in a side tab.
                <button
                  type="button"
                  class="session-service-row session-service-file"
                  onClick={() => {
                    if (ctx.links.open({ href: path(), session: props.session })) props.onClose?.()
                  }}
                >
                  <Icon name="file-document" class="shrink-0 text-v2-icon-icon-muted" />
                  <TruncatedText text={item.name} class="session-summary-label" />
                </button>
              )}
            </Show>
          )}
        </For>
      </Show>
    ),
    Footer: () => (
      <Show when={list().length} fallback={<ServiceEmptyFooter owner={props} service={service} />}>
        <div class="session-service-footer">
          <span class="session-service-config-separator" role="separator" />
          <Show when={service === "skills"}>
            <ServiceSetup owner={props} service={service} />
          </Show>
          <ServiceConfigLink owner={props} service={service} />
        </div>
      </Show>
    ),
  }
}

// A status dot. A failed one shows its error on hover and, given an action, opens the full error.
export function StatusDot(props: { status: string; error?: string; label?: string; onClick?: () => void }) {
  return (
    <Show
      when={props.error}
      fallback={<span class="session-service-dot" data-status={props.status} aria-hidden="true" />}
    >
      {(error) => (
        <Tooltip
          value={<span class="session-service-error">{error()}</span>}
          placement="top"
          openDelay={0}
          class="session-service-dot-tip"
        >
          <Show
            when={props.onClick}
            fallback={<span class="session-service-dot" data-status={props.status} aria-hidden="true" />}
          >
            <button
              type="button"
              class="session-service-dot"
              data-status={props.status}
              aria-label={props.label}
              onClick={(event) => {
                event.stopPropagation()
                props.onClick?.()
              }}
            />
          </Show>
        </Tooltip>
      )}
    </Show>
  )
}

export function ServiceBody(props: { source: ServiceSource; children: JSX.Element }) {
  const ctx = usePlugin()

  return (
    <Show
      when={props.source.view.status !== "loading"}
      fallback={
        <div class="session-service-message" role="status">
          {ctx.t("common.loading")}
        </div>
      }
    >
      <Show
        when={props.source.view.status === "ready"}
        fallback={
          <div class="session-service-message" role="alert">
            <p>{ctx.t("common.requestFailed")}</p>
            <button type="button" class="session-summary-row" onClick={() => props.source.retry()}>
              {ctx.t("retry")}
            </button>
          </div>
        }
      >
        {props.children}
      </Show>
    </Show>
  )
}

// Shown once the list is, as ServiceBody shows it.
export function ServiceFooter(props: { source: ServiceSource }) {
  return (
    <Show when={props.source.view.status === "ready"}>
      <props.source.Footer />
    </Show>
  )
}

export function ServiceConfigLink(props: { owner: ServiceProps; service: Service }) {
  const ctx = usePlugin()
  const system = ctx.system
  const local = () => props.owner.session.server.local
  const label = () => ctx.t(local() ? "configure" : "copyConfigPath")

  const action = useConfigAction(props.owner, async (signal) => {
    const session = props.owner.session

    const entries = await session.server.client.config.get(
      { location: { directory: props.owner.directory } },
      { signal },
    )

    const path = serviceConfigFile(entries, props.service)

    if (!path) throw new Error(ctx.t("configFileMissing"))
    signal.throwIfAborted()

    // A local file opens in a side tab beside the session, inside the workspace or not.
    if (local()) {
      if (ctx.links.open({ href: path, session })) return { type: "opened", close: true }
      await ctx.desktop?.reveal(path)

      return { type: "opened", close: false }
    }

    await system.copy(path)

    return { type: "copied" }
  })

  return (
    <Tooltip
      inactive={local()}
      value={ctx.t(action.view().copied ? "ui.message.copied" : "ui.message.copy")}
      placement="top"
      getAnchorRect={(anchor) => anchor?.querySelector("svg")?.getBoundingClientRect()}
      forceOpen={action.view().copied ? true : undefined}
      class="w-full"
    >
      <button
        type="button"
        class="session-service-config"
        disabled={action.view().disabled}
        onMouseDown={(event) => {
          if (!local()) event.preventDefault()
        }}
        onClick={action.activate}
      >
        <Icon
          name={local() ? "settings-gear" : action.view().copied ? "check" : "copy"}
          class="shrink-0 text-v2-icon-icon-muted"
        />
        <span class="session-summary-label">{label()}</span>
      </button>
    </Tooltip>
  )
}

// Starts a draft session in the global configuration's directory that asks MaiCode to set the service up.
export function ServiceSetup(props: { owner: ServiceProps; service: Service }) {
  const ctx = usePlugin()

  const action = useConfigAction(props.owner, async (signal) => {
    const session = props.owner.session

    const entries = await session.server.client.config.get(
      { location: { directory: props.owner.directory } },
      { signal },
    )

    signal.throwIfAborted()
    ctx.layout.draft({
      server: session.server.id,
      directory: globalConfigDirectory(entries, props.owner.directory),
      prompt: ctx.t(`setup.${props.service}.prompt`),
    })

    return { type: "opened", close: true }
  })

  return (
    <button type="button" class="session-service-config" disabled={action.view().disabled} onClick={action.activate}>
      <Icon name="plus" class="shrink-0 text-v2-icon-icon-muted" />
      <span class="session-summary-label">{ctx.t(`setup.${props.service}`)}</span>
    </button>
  )
}

export type ServiceLoad<T> = {
  readonly view: Accessor<ServiceLoadView<T>>
  refresh: () => void
  retry: () => void
  /** The server announced a change to the list. */
  invalidate: () => void
}

// Loads a service's list through its machine while the popover or drawer shows it: one load at a time, bounded by a
// timeout, and ended when the list hides, the server's data store changes, or the list unmounts.
export function useServiceLoad<T>(
  owner: ServiceProps,
  input: {
    /** The list the server's data store already holds, for a list that lives there. */
    cached: () => T | undefined
    /** Keeps the loaded list across a new data store, for a list that lives only in the machine. */
    retain: boolean
    task: (signal: AbortSignal) => Promise<T>
  },
): ServiceLoad<T> {
  const ctx = usePlugin()
  const [loadState, setLoadState] = createSignal<ServiceLoadState<T>>(initialServiceLoadState())
  const runs = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()

  const dispatch = (event: ServiceLoadEvent<T>) => {
    const previous = untrack(loadState)
    const next = transitionServiceLoad(previous, event)

    if (next.state !== previous) setLoadState(() => next.state)
    next.effects.forEach(run)
  }

  const run = (effect: ServiceLoadEffect) => {
    if (effect.type === "run") {
      const attempt = effect.attempt
      const controller = new AbortController()

      runs.set(attempt, {
        controller,
        timer: setTimeout(() => dispatch({ type: "load.timed-out", attempt }), effect.timeoutMs),
      })
      void Promise.try(() => input.task(AbortSignal.any([ctx.signal, controller.signal]))).then(
        (value) => dispatch({ type: "load.succeeded", attempt, value }),
        () => dispatch({ type: "load.failed", attempt }),
      )

      return
    }

    const handle = runs.get(effect.attempt)
    runs.delete(effect.attempt)
    clearTimeout(handle?.timer)
    handle?.controller.abort()
  }

  // Follows whether the list shows, the server's data store, and whether that store already holds the list.
  createKeyed(
    () => ({ shown: owner.shown, source: owner.session.server.data, cached: input.cached() }),
    (current) =>
      dispatch({
        type: "context.changed",
        shown: current.shown,
        source: current.source,
        cached: current.cached,
        retain: input.retain,
      }),
    {
      equals: (previous, next) =>
        previous.shown === next.shown && previous.source === next.source && previous.cached === next.cached,
    },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  return {
    view: createMemo(() => serviceLoadView(loadState())),
    refresh: () => dispatch({ type: "refresh.requested" }),
    retry: () => dispatch({ type: "retry.requested" }),
    invalidate: () => dispatch({ type: "invalidated" }),
  }
}

export type ConfigActionResult = { readonly type: "opened"; readonly close: boolean } | { readonly type: "copied" }

// Runs a footer action through its machine: one run at a time, bounded by a timeout, and ended with the popover.
export function useConfigAction(owner: ServiceProps, task: (signal: AbortSignal) => Promise<ConfigActionResult>) {
  const ctx = usePlugin()
  const [actionState, setActionState] = createSignal<ConfigActionState>(initialConfigActionState)
  const runs = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()
  let reset: ReturnType<typeof setTimeout> | undefined

  const dispatch = (event: ConfigActionEvent) => {
    const previous = untrack(actionState)
    const next = transitionConfigAction(previous, event)

    if (next.state !== previous) setActionState(next.state)
    next.effects.forEach(run)
  }

  const run = (effect: ConfigActionEffect) => {
    if (effect.type === "run") {
      const attempt = effect.attempt
      const controller = new AbortController()

      runs.set(attempt, {
        controller,
        timer: setTimeout(() => dispatch({ type: "timed-out", attempt }), effect.timeoutMs),
      })
      void task(AbortSignal.any([ctx.signal, controller.signal])).then(
        (result) => dispatch({ ...result, attempt }),
        (error) => dispatch({ type: "failed", attempt, error: error instanceof Error ? error.message : String(error) }),
      )

      return
    }

    if (effect.type === "abort") {
      const handle = runs.get(effect.attempt)
      runs.delete(effect.attempt)
      clearTimeout(handle?.timer)
      handle?.controller.abort()

      return
    }

    if (effect.type === "schedule-reset") {
      const attempt = effect.attempt
      clearTimeout(reset)
      reset = setTimeout(() => dispatch({ type: "copied.expired", attempt }), effect.delayMs)

      return
    }

    if (effect.type === "cancel-reset") return clearTimeout(reset)

    if (effect.type === "close-owner") return owner.onClose?.()

    showToast({
      variant: "error",
      title: ctx.t("common.requestFailed"),
      description: effect.type === "toast-failed" ? effect.error : ctx.t("timedOut"),
    })
  }

  // Hiding the popover or drawer drops the copied mark, so its tooltip does not stay open over nothing.
  createKeyed(
    () => owner.shown,
    () => undefined,
    { otherwise: () => dispatch({ type: "hidden" }) },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  return { view: () => configActionView(actionState()), activate: () => dispatch({ type: "activate" }) }
}

export function ServiceEmpty(props: { title: string }) {
  return (
    <div class="session-service-empty">
      <strong>{props.title}</strong>
    </div>
  )
}

export function ServiceEmptyFooter(props: { owner: ServiceProps; service: Service }) {
  return (
    <div class="session-service-footer">
      <span class="session-service-config-separator" role="separator" />
      <ServiceSetup owner={props.owner} service={props.service} />
      <ServiceConfigLink owner={props.owner} service={props.service} />
    </div>
  )
}

export function pluginLabel(plugin: PluginInfo) {
  if (plugin.id) return plugin.id

  if (plugin.source.type === "package") return plugin.source.target

  if (plugin.source.type === "local") return plugin.source.path

  return plugin.source.type
}

export function focusables(root: HTMLElement) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])",
    ),
  ]
}

export type Point = { x: number; y: number }

export function insideTriangle(point: Point, a: Point, b: Point, c: Point) {
  const side = (p: Point, q: Point) => (q.x - p.x) * (point.y - p.y) - (q.y - p.y) * (point.x - p.x)
  const sides = [side(a, b), side(b, c), side(c, a)]

  return sides.every((value) => value >= 0) || sides.every((value) => value <= 0)
}
