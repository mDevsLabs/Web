export * as ShellScan from "./scan.js"

export { scan } from "./scan/bash.js"
export { scanPowerShell } from "./scan/powershell.js"
export type { Dialect, OpaqueReason, Result } from "./scan/types.js"
