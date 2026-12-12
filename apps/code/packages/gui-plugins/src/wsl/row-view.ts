import type { WslMaiCodeCheck, WslServersState } from "./contract"

/** A configured distro's settings row, from main's state alone. A server still starting can be updated or removed. */
export function wslRowView(state: WslServersState | undefined, distro: string) {
  const job = state?.distroJobs[distro]
  const check = state?.maiChecks[distro]
  const action = maiAction(check)
  const runtime = state?.servers.find((item) => item.config.distro === distro)?.runtime.kind
  const free = !job || job === "starting"

  return {
    version: check?.version ?? null,
    button: action ? { label: job === "updating" ? "server.updating" : action, disabled: !free } : null,
    retry: !job && (runtime === "failed" || runtime === "stopped"),
    removable: free,
  }
}

function maiAction(check: WslMaiCodeCheck | undefined) {
  if (!check) return

  if (!check.resolvedPath) return "onboarding.installMaiCode"

  if (check.matchesDesktop === false) return "onboarding.updateMaiCode"
}
