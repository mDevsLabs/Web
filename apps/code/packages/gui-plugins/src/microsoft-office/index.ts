import { Plugin } from "@mdevs/mai-plugin/gui"
import en from "./i18n/en"
import fr from "./i18n/fr"

/** Read-only previews of Word, Excel and PowerPoint files in the file view. */
export default Plugin.define({
  i18n: { en, fr },
})
