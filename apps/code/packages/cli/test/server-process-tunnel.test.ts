import { describe, expect, test } from "bun:test"
import { shouldStartRemoteTunnel } from "../src/server-process"

describe("shouldStartRemoteTunnel", () => {
  test("désactive toujours le tunnel en environnement de test ou si MAI_CODE_TEST_HOME est défini", () => {
    expect(
      shouldStartRemoteTunnel({
        env: { NODE_ENV: "test", MAI_ENABLE_REMOTE_TUNNEL: "1" },
        hasAuthenticatedSession: true,
        hasRemoteConfig: true,
      }),
    ).toBe(false)

    expect(
      shouldStartRemoteTunnel({
        env: { MAI_CODE_TEST_HOME: "/tmp/test-home", MAI_ENABLE_REMOTE_TUNNEL: "1" },
        hasAuthenticatedSession: true,
        hasRemoteConfig: true,
      }),
    ).toBe(false)
  })

  test("respecte MAI_DISABLE_REMOTE_TUNNEL même si la config ou la session est active", () => {
    expect(
      shouldStartRemoteTunnel({
        env: { MAI_DISABLE_REMOTE_TUNNEL: "true", MAI_ENABLE_REMOTE_TUNNEL: "1" },
        hasAuthenticatedSession: true,
        hasRemoteConfig: true,
      }),
    ).toBe(false)
  })

  test("active le tunnel via MAI_ENABLE_REMOTE_TUNNEL, config.remote ou session mAI active", () => {
    expect(
      shouldStartRemoteTunnel({
        env: { MAI_ENABLE_REMOTE_TUNNEL: "1" },
        hasAuthenticatedSession: false,
        hasRemoteConfig: false,
      }),
    ).toBe(true)

    expect(
      shouldStartRemoteTunnel({
        env: {},
        hasAuthenticatedSession: false,
        hasRemoteConfig: true,
      }),
    ).toBe(true)

    expect(
      shouldStartRemoteTunnel({
        env: {},
        hasAuthenticatedSession: true,
        hasRemoteConfig: false,
      }),
    ).toBe(true)
  })

  test("reste inactif au démarrage sans session mAI ni option distante explicite", () => {
    expect(
      shouldStartRemoteTunnel({
        env: {},
        hasAuthenticatedSession: false,
        hasRemoteConfig: false,
      }),
    ).toBe(false)
  })
})
