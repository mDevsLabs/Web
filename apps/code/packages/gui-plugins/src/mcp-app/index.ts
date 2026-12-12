import { Plugin } from "@mdevs/mai-plugin/gui"
import en from "./i18n/en"
import fr from "./i18n/fr"

export default Plugin.define({
  i18n: { en, fr },
})
