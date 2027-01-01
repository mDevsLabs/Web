import { Provider } from "../../provider.js"
import { mai } from "../mai.js"
export type Settings = Provider.SettingsOf<typeof mai, "openai-speech">
export const model = Provider.entrypoint(mai, { api: "openai-speech" })
