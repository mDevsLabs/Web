import { expect, test } from "bun:test"
import { takeDraft } from "../src/component/prompt/draft-stash"
import { createAppFixture } from "./fixture/app"
import { json } from "./fixture/tui-client"

const location = {
  directory: "/tmp/mai/packages/tui",
  project: { id: "project", directory: "/tmp/mai", canonical: "/tmp/mai" },
}

test("unauthenticated TUI opens without models and blocks message sending with login prompt", async () => {
  takeDraft(undefined)
  const sessionRequests: string[] = []
  await using setup = await createAppFixture({
    config: { animations: false, experimental: { "new-designs": false } },
    fetch: async (url) => {
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [] })
      if (url.pathname === "/api/model") return json({ location, data: [] })
      if (url.pathname === "/api/integration")
        return json({ location, data: [{ id: "mai", name: "mAI", methods: [], connections: [] }] })
      if (
        url.pathname.startsWith("/api/session") &&
        url.pathname !== "/api/session" &&
        url.pathname !== "/api/session/active"
      ) {
        sessionRequests.push(url.pathname)
      }
      if (url.pathname === "/api/session") return json({ data: [], cursor: {} })
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Aucun modèle disponible"), { maxPasses: 120 })

  await setup.mockInput.typeText("Bonjour mAI")
  await setup.waitForFrame((frame) => frame.includes("Bonjour mAI"), { maxPasses: 120 })
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Compte mAI") || frame.includes("Se connecter à mAI"), {
    maxPasses: 120,
  })
  expect(setup.captureCharFrame()).not.toContain("mai login")
  expect(setup.captureCharFrame()).toContain("Se connecter à mAI")
  expect(setup.captureCharFrame()).toContain("Créer un compte mAI")
  expect(sessionRequests).toEqual([])
  takeDraft(undefined)
}, 45_000)

test("unauthenticated model dialog lists no models and offers mAI login", async () => {
  takeDraft(undefined)
  await using setup = await createAppFixture({
    config: { animations: false, experimental: { "new-designs": true } },
    fetch: async (url) => {
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [] })
      if (url.pathname === "/api/model") return json({ location, data: [] })
      if (url.pathname === "/api/integration")
        return json({ location, data: [{ id: "mai", name: "mAI", methods: [], connections: [] }] })
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Aucun modèle disponible"), { maxPasses: 120 })

  await setup.mockInput.typeText("/models")
  await setup.waitForFrame((frame) => frame.includes("/models"), { maxPasses: 120 })
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Se connecter à mAI (/login)"), { maxPasses: 120 })
  expect(setup.captureCharFrame()).not.toContain("mai login")
}, 45_000)

test("TUI /login masks password, validates errors, retries bad OTP and resends code without mai login", async () => {
  takeDraft(undefined)
  let resendCalls = 0
  let loginCalls = 0
  let reloadCalls = 0
  let verified = false

  await using setup = await createAppFixture({
    config: { animations: false, experimental: { "new-designs": false } },
    fetch: async (url, req) => {
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [] })
      if (url.pathname === "/api/model") return json({ location, data: [] })
      if (url.pathname === "/api/integration")
        return json({ location, data: [{ id: "mai", name: "mAI", methods: [], connections: [] }] })
      if (url.pathname === "/api/location/reload") {
        reloadCalls += 1
        return json({ ok: true })
      }
      if (url.pathname === "/mai-auth/status") {
        return json({
          authenticated: verified,
          email: verified ? "alice@mai.dev" : null,
          tier: verified ? "pro" : null,
          source: verified ? "session" : "none",
        })
      }
      if (url.pathname === "/mai-auth/login") {
        loginCalls += 1
        const body = req ? (JSON.parse(await req.text()) as { identifier?: string; password?: string }) : {}
        if (body.password !== "PassSecret") {
          return json({ ok: false, status: 401, message: "Mot de passe mAI invalide." }, { status: 401 })
        }
        return json({ ok: true, status: "verification_required", email: "alice@mai.dev" })
      }
      if (url.pathname === "/mai-auth/resend-code") {
        resendCalls += 1
        return json({ ok: true, message: "Un nouveau code a été envoyé à alice@mai.dev." })
      }
      if (url.pathname === "/mai-auth/verify-login") {
        const body = req ? (JSON.parse(await req.text()) as { code?: string }) : {}
        if (body.code !== "654321") {
          return json({ ok: false, status: 401, message: "Code OTP expiré ou invalide." }, { status: 401 })
        }
        verified = true
        return json({ ok: true, status: "authenticated", tier: "pro", email: "alice@mai.dev" })
      }
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Aucun modèle disponible"), { maxPasses: 120 })

  await setup.mockInput.typeText("/login")
  await setup.waitForFrame((frame) => frame.includes("/login"), { maxPasses: 120 })
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Se connecter à mAI"), { maxPasses: 120 })
  expect(setup.captureCharFrame()).not.toContain("mai login")
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Connexion mAI"), { maxPasses: 120 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("L'identifiant ou l'adresse e-mail est requis."), {
    maxPasses: 120,
  })

  await setup.mockInput.typeText("alice@mai.dev")
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Mot de passe mAI"), { maxPasses: 120 })
  await setup.mockInput.typeText("WrongPass")
  await setup.waitForFrame((frame) => frame.includes("•••••••••"), { maxPasses: 120 })
  expect(setup.captureCharFrame()).not.toContain("WrongPass")
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Mot de passe mAI invalide."), { maxPasses: 120 })
  expect(loginCalls).toBe(1)

  for (let i = 0; i < 12; i++) setup.mockInput.pressBackspace()
  await setup.mockInput.typeText("PassSecret")
  expect(setup.captureCharFrame()).not.toContain("PassSecret")
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Code envoyé à alice@mai.dev"), { maxPasses: 120 })
  await setup.mockInput.typeText("000000")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Code OTP expiré ou invalide."), { maxPasses: 120 })

  for (let i = 0; i < 8; i++) setup.mockInput.pressBackspace()
  await setup.mockInput.typeText("renvoyer")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Un nouveau code a été envoyé à alice@mai.dev."), {
    maxPasses: 120,
  })
  expect(resendCalls).toBe(1)

  for (let i = 0; i < 10; i++) setup.mockInput.pressBackspace()
  await setup.mockInput.typeText("654321")
  setup.mockInput.pressEnter()

  await setup.waitForFrame(() => verified && reloadCalls >= 1, { maxPasses: 120 })
  expect(verified).toBe(true)
  expect(reloadCalls).toBe(1)
  takeDraft(undefined)
}, 45_000)

test("DialogMaiAccount affiche une erreur explicite si /mai-auth/status échoue", async () => {
  takeDraft(undefined)
  await using setup = await createAppFixture({
    config: { animations: false, experimental: { "new-designs": false } },
    fetch: async (url) => {
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [] })
      if (url.pathname === "/api/model") return json({ location, data: [] })
      if (url.pathname === "/api/integration")
        return json({ location, data: [{ id: "mai", name: "mAI", methods: [], connections: [] }] })
      if (url.pathname === "/mai-auth/status") {
        return json({ ok: false, message: "Service d'authentification hors ligne." }, { status: 503 })
      }
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Aucun modèle disponible"), { maxPasses: 120 })

  await setup.mockInput.typeText("/login")
  await setup.waitForFrame((frame) => frame.includes("/login"), { maxPasses: 120 })
  setup.mockInput.pressEnter()

  await setup.waitForFrame((frame) => frame.includes("Service d'authentification hors ligne."), { maxPasses: 120 })
  expect(setup.captureCharFrame()).toContain("Réessayer la vérification du compte")
  takeDraft(undefined)
}, 45_000)

test("DialogMaiAccount rejette une réponse HTML 200 sur /mai-auth/status", async () => {
  takeDraft(undefined)
  await using setup = await createAppFixture({
    config: { animations: false, experimental: { "new-designs": false } },
    fetch: async (url) => {
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [] })
      if (url.pathname === "/api/model") return json({ location, data: [] })
      if (url.pathname === "/api/integration")
        return json({ location, data: [{ id: "mai", name: "mAI", methods: [], connections: [] }] })
      if (url.pathname === "/mai-auth/status") {
        return new Response("<!doctype html><html><body>Web UI</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      }
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Aucun modèle disponible"), { maxPasses: 120 })

  await setup.mockInput.typeText("/login")
  await setup.waitForFrame((frame) => frame.includes("/login"), { maxPasses: 120 })
  setup.mockInput.pressEnter()

  await setup.waitForFrame(
    (frame) => frame.includes("Réponse invalide du serveur mAI local") && frame.includes("contenu non"),
    { maxPasses: 120 },
  )
  expect(setup.captureCharFrame()).toContain("Réessayer la vérification du compte")
  takeDraft(undefined)
}, 45_000)
