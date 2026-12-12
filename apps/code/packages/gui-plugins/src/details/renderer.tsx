import { lazy, onCleanup, Suspense } from "solid-js"
import { Slot, Style, type Plugin } from "@mdevs/mai-plugin/gui"
import type Details from "./index"
import { DetailsHeader, type DetailsMenus } from "./popover"
import { BuiltinSlot, onIdle } from "@mdevs/mai-plugin/gui/builtin"
import type { McpControllers } from "./server-panel"
import type { WorkspaceMoveControllers } from "./workspace-menu"

const setup: Plugin.Setup<typeof Details> = (ctx) => {
  const menus: DetailsMenus = new Set()
  // MCP toggles and error dialogs outlive the popover that started them.
  const mcp: McpControllers = new Map()
  // Moves and their recovery dialogs outlive the location menu, which closes when the user picks a destination.
  const moves: WorkspaceMoveControllers = new Map()

  const DetailsPanel = lazy(() =>
    Promise.all([import("./panel"), import("./details.css?inline")]).then(([panel, css]) => {
      ctx.add(Style, css.default)

      return panel
    }),
  )

  const LocationMenu = lazy(() => import("./location-menu"))
  const LocationWorkspace = lazy(() => import("./location-workspace"))

  // Compile the panel while the app idles, so the first open renders at once.
  onCleanup(
    onIdle(() => {
      void DetailsPanel.preload()
      void LocationMenu.preload()
      void LocationWorkspace.preload()
    }),
  )

  ctx.add(Slot, {
    at: "session.header",
    order: 20,
    render: (input) => (
      <DetailsHeader menus={menus} session={input.session} active={input.active} panel={DetailsPanel} mcp={mcp} />
    ),
  })

  ctx.add(Slot, {
    at: "session.location.menu",
    render: (input) => (
      <Suspense>
        <LocationMenu session={input.session} screen={input.screen} shown={input.shown} />
      </Suspense>
    ),
  })

  ctx.add(BuiltinSlot, {
    at: "session.location.workspace",
    render: (input) => (
      <Suspense>
        <LocationWorkspace {...input} moves={moves} />
      </Suspense>
    ),
  })
}

export default setup
