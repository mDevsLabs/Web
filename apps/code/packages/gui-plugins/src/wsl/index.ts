import { builtinCatalog } from "@mdevs/mai-plugin/gui/builtin"
import { Plugin } from "@mdevs/mai-plugin/gui"
import fr from "./i18n/fr"

export default Plugin.define({
  os: ["windows"],
  i18n: builtinCatalog({ fr }),
})
