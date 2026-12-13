import { DESKTOP_NATIVE_FRENCH } from "./desktop-native"
import { dict as common } from "./fr/common"
import { dict as session } from "./fr/session"
import { dict as navigation } from "./fr/navigation"
import { dict as feedback } from "./fr/feedback"
import { dict as workspace } from "./fr/workspace"
import { dict as settings } from "./fr/settings"
import { dict as models } from "./fr/models"

export const dict = {
  ...DESKTOP_NATIVE_FRENCH,
  ...common,
  ...session,
  ...navigation,
  ...feedback,
  ...workspace,
  ...settings,
  ...models,
}

export default dict
