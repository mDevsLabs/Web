// Repli logiciel GPU pour Linux lorsque aucun périphérique DRM (/dev/dri) n'est exposé.
import fs from "node:fs";

export interface GpuFallbackDecision {
  disableHardwareAcceleration: boolean;
  reason?: "env" | "no-drm-device";
  switches: readonly string[];
}

export function hasLinuxDrmDevice(
  exists: (p: string) => boolean = fs.existsSync,
  readDir: (p: string) => string[] = fs.readdirSync
): boolean {
  try {
    if (!exists("/dev/dri")) return false;
    return readDir("/dev/dri").some(
      (entry) => entry.startsWith("renderD") || entry.startsWith("card")
    );
  } catch {
    return false;
  }
}

export function decideGpuFallback(input: {
  env: Readonly<Record<string, string | undefined>>;
  hasDrmDevice: boolean;
  platform: NodeJS.Platform;
}): GpuFallbackDecision {
  if (
    input.env.MAI_DISABLE_GPU === "1" ||
    input.env.ELECTRON_DISABLE_GPU === "1"
  ) {
    return {
      disableHardwareAcceleration: true,
      reason: "env",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    };
  }
  if (input.platform === "linux" && !input.hasDrmDevice) {
    return {
      disableHardwareAcceleration: true,
      reason: "no-drm-device",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    };
  }
  return { disableHardwareAcceleration: false, switches: [] };
}

export function applyLinuxGpuFallback(targetApp: {
  commandLine: { appendSwitch: (name: string, value?: string) => void };
  disableHardwareAcceleration: () => void;
}): GpuFallbackDecision {
  const decision = decideGpuFallback({
    env: process.env,
    hasDrmDevice: process.platform === "linux" ? hasLinuxDrmDevice() : true,
    platform: process.platform,
  });
  if (!decision.disableHardwareAcceleration) return decision;
  targetApp.disableHardwareAcceleration();
  for (const flag of decision.switches) {
    targetApp.commandLine.appendSwitch(flag);
  }
  return decision;
}
