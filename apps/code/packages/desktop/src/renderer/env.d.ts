import type { ElectronNative } from "../preload/types"

declare module "@mdevs/icons/svg/*?raw" {
  const src: string
  export default src
}

declare global {
  interface ImportMetaEnv {
    readonly MAI_CODE_TEST_ONBOARDING: boolean
  }

  interface Window {
    electron: ElectronNative
  }
}
