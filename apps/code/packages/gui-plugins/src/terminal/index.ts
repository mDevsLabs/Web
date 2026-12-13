import { builtinCatalog } from "@mdevs/mai-plugin/gui/builtin"
import { Plugin } from "@mdevs/mai-plugin/gui"
import fr from "./i18n/fr"

/** Published as `terminal.toggle`; the desktop menu names it. */
export const terminalToggleCommand = { id: "toggle", bind: "ctrl+`" }

export default Plugin.define({
  i18n: builtinCatalog({ fr }),
})
