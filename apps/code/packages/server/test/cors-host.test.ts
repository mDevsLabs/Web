import { describe, expect, test } from "bun:test"
import { extractAllowedHostsFromUrls, isAllowedRequestHost } from "../src/cors"

describe("isAllowedRequestHost + extractAllowedHostsFromUrls (SEC-49)", () => {
  test("autorise loopback ainsi que l'hôte exact du tunnel OpenTunnel actif", () => {
    const allowed = extractAllowedHostsFromUrls([
      "http://127.0.0.1:49374",
      "https://0123456789abcdef0123456789abcdef.my-device.opentunnel.dev",
    ])

    expect(isAllowedRequestHost("127.0.0.1:49374", allowed)).toBe(true)
    expect(isAllowedRequestHost("localhost:49374", allowed)).toBe(true)
    expect(isAllowedRequestHost("0123456789abcdef0123456789abcdef.my-device.opentunnel.dev", allowed)).toBe(true)
    expect(isAllowedRequestHost("0123456789abcdef0123456789abcdef.my-device.opentunnel.dev:443", allowed)).toBe(true)
  })

  test("refuse tout autre hôte ou sous-domaine non déclaré (anti DNS rebinding)", () => {
    const allowed = extractAllowedHostsFromUrls([
      "http://127.0.0.1:49374",
      "https://0123456789abcdef0123456789abcdef.my-device.opentunnel.dev",
    ])

    expect(isAllowedRequestHost("evil.attacker.example", allowed)).toBe(false)
    expect(isAllowedRequestHost("autre-route.my-device.opentunnel.dev", allowed)).toBe(false)
    expect(isAllowedRequestHost(undefined, allowed)).toBe(false)
  })
})
