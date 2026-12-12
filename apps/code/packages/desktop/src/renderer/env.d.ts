import type { ElectronNative } from "../preload/types"

declare global {
  interface ImportMetaEnv {
    readonly MAI_CODE_TEST_ONBOARDING: boolean
  }

  interface Window {
    electron: ElectronNative
  }
}
