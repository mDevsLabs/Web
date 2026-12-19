import { describe, expect, test } from "bun:test"
import { decideGpuFallback, hasLinuxDrmDevice } from "./gpu-fallback"

describe("gpu-fallback", () => {
  test("détecte les périphériques DRM Linux", () => {
    expect(
      hasLinuxDrmDevice(
        (p) => p === "/dev/dri",
        () => ["renderD128", "card0"],
      ),
    ).toBe(true)
    expect(
      hasLinuxDrmDevice(
        () => false,
        () => [],
      ),
    ).toBe(false)
    expect(
      hasLinuxDrmDevice(
        (p) => p === "/dev/dri",
        () => ["by-path"],
      ),
    ).toBe(false)
  })

  test("désactive l'accélération matérielle sur Linux sans DRM ou via env", () => {
    expect(decideGpuFallback({ platform: "linux", env: {}, hasDrmDevice: false })).toEqual({
      disableHardwareAcceleration: true,
      reason: "no-drm-device",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    })
    expect(decideGpuFallback({ platform: "linux", env: {}, hasDrmDevice: true })).toEqual({
      disableHardwareAcceleration: false,
      switches: [],
    })
    expect(decideGpuFallback({ platform: "darwin", env: { MAI_DISABLE_GPU: "1" }, hasDrmDevice: false })).toEqual({
      disableHardwareAcceleration: true,
      reason: "env",
      switches: ["disable-gpu-sandbox", "disable-gpu-compositing"],
    })
  })
})
