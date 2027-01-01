import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  getLocalDevicePublicIdentity,
  matchCurrentLocalDevice,
  readStoredLocalDeviceState,
  registerLocalDeviceWithServer,
  sendLocalDeviceHeartbeat,
} from "../src/index.js"

const tempDirs: string[] = []

function makeEnv(): Record<string, string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mai-dev-reg-"))
  tempDirs.push(dir)
  return {
    MAI_DEVICE_KEY_FILE: path.join(dir, "device-key.json"),
    MAI_DEVICE_STATE_FILE: path.join(dir, "device-state.json"),
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { force: true, recursive: true })
  }
})

describe("device-registration", () => {
  test("enregistre automatiquement l'appareil et mémorise son état local", async () => {
    const env = makeEnv()
    const calls: Array<{ url: string; method?: string; body?: string }> = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, method: init?.method, body: typeof init?.body === "string" ? init.body : undefined })
      return new Response(
        JSON.stringify({
          ok: true,
          reassociated: false,
          relaySecret: "secret-test",
          device: {
            id: "11111111-1111-4111-8111-111111111111",
            name: "mon-poste",
            fingerprintShort: `${getLocalDevicePublicIdentity(env).fingerprint.slice(0, 12)}…`,
          },
          session: {
            expiresAt: "2027-01-01T00:00:00.000Z",
            refreshToken: "refresh-1",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      )
    }) as typeof fetch

    const res = await registerLocalDeviceWithServer({
      apiBase: "https://mai.test/api/code",
      cliVersion: "1.0.0",
      env,
      fetchImpl,
      token: "jwt-test",
    })

    expect(res.ok).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe("https://mai.test/api/code/devices")
    expect(calls[0]!.method).toBe("POST")

    const stored = readStoredLocalDeviceState(env)
    expect(stored?.deviceId).toBe("11111111-1111-4111-8111-111111111111")
    expect(stored?.apiBase).toBe("https://mai.test/api/code")
  })

  test("identifie l'appareil courant via fingerprintShort", () => {
    const env = makeEnv()
    const id = getLocalDevicePublicIdentity(env)
    const devices = [
      { id: "dev-a", name: "Autre", fingerprintShort: "000000000000…" },
      { id: "dev-b", name: "Ici", fingerprintShort: `${id.fingerprint.slice(0, 12)}…` },
    ]
    const matched = matchCurrentLocalDevice(devices, id.fingerprint, null)
    expect(matched?.id).toBe("dev-b")
  })

  test("sendLocalDeviceHeartbeat enregistre automatiquement si aucun état local n'existe", async () => {
    const env = makeEnv()
    let hitRegister = false
    const fetchImpl = (async (input: string | URL | Request) => {
      if (String(input).endsWith("/devices")) {
        hitRegister = true
        return new Response(
          JSON.stringify({
            ok: true,
            device: { id: "22222222-2222-4222-8222-222222222222", name: "auto-poste" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        )
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as typeof fetch

    const hb = await sendLocalDeviceHeartbeat({
      apiBase: "https://mai.test/api/code",
      env,
      fetchImpl,
      token: "jwt-test",
    })
    expect(hitRegister).toBe(true)
    expect(hb.ok).toBe(true)
    expect(hb.deviceId).toBe("22222222-2222-4222-8222-222222222222")
  })

  test("transmet tunnelUrl lors de l'enregistrement et du heartbeat", async () => {
    const env = makeEnv()
    const payloads: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {}
      payloads.push({ url, body })
      if (url.endsWith("/devices")) {
        return new Response(
          JSON.stringify({
            ok: true,
            relaySecret: "secret-tunnel-1",
            device: { id: "33333333-3333-4333-8333-333333333333", name: "poste-tunnel" },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        )
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as typeof fetch

    const reg = await registerLocalDeviceWithServer({
      apiBase: "https://mai.test/api/code",
      env,
      fetchImpl,
      token: "jwt-test",
      tunnelUrl: "https://route1.tunnel.example",
    })
    expect(reg.ok).toBe(true)
    expect(payloads[0]!.body.tunnelUrl).toBe("https://route1.tunnel.example")

    const hb = await sendLocalDeviceHeartbeat({
      apiBase: "https://mai.test/api/code",
      env,
      fetchImpl,
      token: "jwt-test",
      tunnelUrl: "https://route2.tunnel.example",
    })
    expect(hb.ok).toBe(true)
    expect(payloads[1]!.url).toBe("https://mai.test/api/code/devices/heartbeat")
    expect(payloads[1]!.body.tunnelUrl).toBe("https://route2.tunnel.example")
    expect(readStoredLocalDeviceState(env)?.tunnelUrl).toBe("https://route2.tunnel.example")
  })
})
