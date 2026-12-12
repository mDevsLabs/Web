import { ensurePluginRuntime, provides } from "@mdevs/mai-plugin/runtime"
import { Plugin, PluginContextProvider, usePlugin } from "@mdevs/mai-plugin/tui"
import { ensureRuntimePluginSupport } from "@opentui/solid/runtime-plugin-support/configure"

ensurePluginRuntime()
ensureRuntimePluginSupport({
  additional: {
    "@mdevs/mai-plugin/tui": { Plugin, PluginContextProvider, usePlugin },
  },
  preserve: provides,
})
