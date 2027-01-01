import { describe, expect, test } from "bun:test"
import { notifyMaiAuthenticated, onMaiAuthenticated } from "../src/mai-auth-routes/helpers"

describe("onMaiAuthenticated", () => {
  test("notifie les abonnés actifs puis s'arrête après désabonnement", () => {
    let calls = 0
    const unsubscribe = onMaiAuthenticated(() => {
      calls += 1
    })

    notifyMaiAuthenticated()
    expect(calls).toBe(1)

    unsubscribe()
    notifyMaiAuthenticated()
    expect(calls).toBe(1)
  })

  test("isole les exceptions d'un abonné sans bloquer les suivants", () => {
    let secondCalls = 0
    const offFirst = onMaiAuthenticated(() => {
      throw new Error("boom")
    })
    const offSecond = onMaiAuthenticated(() => {
      secondCalls += 1
    })

    try {
      expect(() => notifyMaiAuthenticated()).not.toThrow()
      expect(secondCalls).toBe(1)
    } finally {
      offFirst()
      offSecond()
    }
  })
})
