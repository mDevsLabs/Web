import { builtinCatalog } from "@mdevs/mai-plugin/gui/builtin"
import { Plugin, Store } from "@mdevs/mai-plugin/gui"
import { OpenAppPreferences } from "./apps"
import fr from "./i18n/fr"

export default Plugin.define({
  stores: {
    // The open-in-app choice. Only the desktop reads it.
    app: Store.global(OpenAppPreferences, { app: "finder" }, "open.app"),
  },
  i18n: builtinCatalog({ fr }),
})
