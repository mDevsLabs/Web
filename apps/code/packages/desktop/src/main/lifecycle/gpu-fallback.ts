import { existsSync, readdirSync } from "node:fs"

export interface GpuFallbackEnvironment {
  readonly platform: NodeJS.Platform
  readonly env: Readonly<Record<string, string | undefined>>
  readonly hasDrmDevice: boolean
}

export interface GpuFallbackDecision {
  readonly disableHardwareAcceleration: boolean
  readonly reason?: "env" | "no-drm-device"
  readonly switches: readonly string[]
}

/**
 * Détecte la présence d'au moins un périphérique DRM Linux (`/dev/dri/renderD*`
 * ou `/dev/dri/card*`). En conteneur/VM sans GPU exposé, Chromium tente d'ouvrir
 * DRM/GBM et fait planter le processus GPU (souvent accompagné d'un écran blanc).
 */
export function hasLinuxDrmDevice(exists = existsSync, readDir = readdirSync): boolean {
  try {
    if (!exists("/dev/dri")) return false
    const entries = readDir("/dev/dri")
    return entries.some((name) => name.startsWith("renderD") || name.startsWith("card"))
  } catch {
    return false
  }
}

export function decideGpuFallback(input: GpuFallbackEnvironment): GpuFallbackDecision {
  if (input.env.MAI_DISABLE_GPU === "1" || input.env.ELECTRON_DISABLE_GPU === "1") {
    return {
      disableHardwareAcceleration: true,
      reason: "env",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    }
  }

  if (input.platform === "linux" && !input.hasDrmDevice) {
    return {
      disableHardwareAcceleration: true,
      reason: "no-drm-device",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    }
  }

  return { disableHardwareAcceleration: false, switches: [] }
}

/**
 * Doit être appelé de manière synchrone avant `app.whenReady()`.
 */
export function applyLinuxGpuFallback(targetApp: {
  disableHardwareAcceleration: () => void
  commandLine: { appendSwitch: (name: string, value?: string) => void }
}): GpuFallbackDecision {
  const decision = decideGpuFallback({
    platform: process.platform,
    env: process.env,
    hasDrmDevice: process.platform === "linux" ? hasLinuxDrmDevice() : true,
  })

  if (!decision.disableHardwareAcceleration) return decision

  targetApp.disableHardwareAcceleration()
  for (const flag of decision.switches) {
    targetApp.commandLine.appendSwitch(flag)
  }

  return decision
}
