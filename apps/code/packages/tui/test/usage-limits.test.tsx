import { expect, test } from "bun:test"
import { createAppFixture } from "./fixture/app"
import { tmpdir } from "./fixture/fixture"
import { directory, json } from "./fixture/tui-client"

const location = { directory, project: { id: "proj_test", directory, canonical: directory } }

const model = (id: string, name: string, input: number) => ({
  id,
  modelID: id,
  providerID: "mai",
  name,
  status: "active",
  enabled: true,
  cost: [{ input, output: input * 5, cache: { read: 0, write: 0 } }],
  capabilities: { input: ["text"], output: ["text"], reasoning: false, toolCall: true, attachment: false },
  limit: { context: 1_000_000, output: 64_000 },
  variants: [],
  time: { released: 1 },
})

test("shows what the workspace's limits leave and why a refused turn stopped", async () => {
  await using state = await tmpdir()
  const session = {
    id: "ses_usage_limits",
    projectID: "proj_test",
    location: { directory },
    title: "Usage limits",
    agent: "build",
    model: { providerID: "mai", id: "gpt-5.6-sol" },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  const resetsAt = "2026-11-01T00:00:00.000Z"
  // One request that fills Sol's context costs $4, so the $6 left won't cover three.
  const limits = {
    workspace: { id: "wrk_1", name: "Acme", usageURL: "https://mai-officiel.vercel.app/wrk_1/activity/overview" },
    budgets: [
      {
        id: "picked",
        limit: 50,
        spent: 44,
        scope: "each",
        per: "set",
        coverage: "models",
        models: [
          { providerID: "mai", modelID: "gpt-5.6-sol", name: "GPT 5.6 Sol" },
          { providerID: "mai", modelID: "claude-opus-5", name: "Claude Opus 5" },
        ],
        vendors: [],
        picked: true,
        shared: false,
        resetsAt: Date.parse(resetsAt),
      },
    ],
  }
  await using setup = await createAppFixture({
    width: 110,
    height: 36,
    state: state.path,
    args: { sessionID: session.id },
    config: { animations: false, tabs: { mode: "off" }, experimental: { "new-designs": true } },
    fetch: (url) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({
          data: [
            {
              id: "msg_refused",
              type: "assistant",
              agent: "build",
              model: session.model,
              content: [],
              finish: "error",
              error: {
                type: "provider.model-budget-limit",
                message: "You've reached the spend limit for this model. Switch models to keep going.",
                status: 429,
                response: {
                  body: JSON.stringify({
                    type: "error",
                    error: { type: "BudgetLimitError", message: "A budget policy for this model has been reached." },
                    metadata: { coverage: "models", resetsAt },
                  }),
                },
              },
              time: { created: 2, completed: 3 },
            },
            { id: "msg_user", type: "user", text: "Refactor the parser", time: { created: 1 } },
          ],
          cursor: {},
        })
      if ([`/api/session/${session.id}/inbox`, `/api/session/${session.id}/permission`].includes(url.pathname))
        return json({ data: [] })
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider")
        return json({ location, data: [{ id: "mai", integrationID: "mai", name: "MaiCode" }] })
      if (url.pathname === "/api/model")
        return json({
          location,
          data: [model("gpt-5.6-sol", "GPT 5.6 Sol", 4), model("claude-opus-5", "Claude Opus 5", 5)],
        })
      if (url.pathname === "/api/integration")
        return json({
          location,
          data: [
            {
              id: "mai",
              name: "MaiCode Console",
              methods: [],
              connections: [{ type: "credential", method: "oauth", id: "cred_console", label: "Acme" }],
            },
          ],
        })
      if (url.pathname === "/api/experimental/usage/limits") return json({ location, data: limits })
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Refactor the parser"))
  // The refused turn says which limit stopped it and how to keep going, and the composer warns as the model runs low.
  await setup.waitForFrame(
    (frame) =>
      frame.includes("Limite d’utilisation de GPT 5.6 Sol atteinte") &&
      frame.includes("Changez de modèle avec") &&
      /GPT 5\.6 Sol MaiCode +\$6 restants/.test(frame) &&
      frame.includes("Niveau bas sur GPT 5.6 Sol"),
  )

  await setup.mockInput.typeText("/usage")
  setup.mockInput.pressEnter()
  // Shared money would look counted twice on every row, so only the selected model shows its amount.
  await setup.waitForFrame(
    (frame) =>
      frame.includes("Espace de travail : Acme") &&
      /Claude Opus 5 +\$6 restants/.test(frame) &&
      !/GPT 5\.6 Sol +\$6 restants/.test(frame),
  )

  setup.mockInput.pressEnter()
  await setup.waitForFrame(
    (frame) =>
      frame.includes("Utilisation › Claude Opus 5") &&
      frame.includes("$6 restants") &&
      frame.includes("$44 utilisés sur $50") &&
      frame.includes("Vous uniquement · GPT 5.6 Sol, Claude Opus 5"),
  )

  // The model picker has no usage action and no per-model detail line; /usage is the way to the full list.
  setup.mockInput.pressEscape()
  await setup.waitForFrame((frame) => !frame.includes("Utilisation › Claude Opus 5"))
  await setup.mockInput.typeText("/models")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Rechercher un modèle mAI") && frame.includes("favori ctrl+f"))
  const picker = setup.captureCharFrame()
  expect(picker).not.toContain("usage ctrl+u")
  expect(picker).not.toContain("per 1M")
}, 15_000)

test("a Go-active refusal points at the model picker", async () => {
  await using state = await tmpdir()
  const session = {
    id: "ses_go_active",
    projectID: "proj_test",
    location: { directory },
    title: "Go active",
    agent: "build",
    model: { providerID: "mai", id: "gpt-5.6-sol" },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  await using setup = await createAppFixture({
    width: 110,
    height: 30,
    state: state.path,
    args: { sessionID: session.id },
    config: { animations: false, tabs: { mode: "off" }, experimental: { "new-designs": true } },
    fetch: (url) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({
          data: [
            {
              id: "msg_go_active",
              type: "assistant",
              agent: "build",
              model: session.model,
              content: [],
              finish: "error",
              error: {
                type: "provider.go-active",
                message: "mAI Code Go is active. Switch to an mAI Code Go model to keep going.",
                status: 429,
              },
              time: { created: 2, completed: 3 },
            },
            { id: "msg_user", type: "user", text: "Refactor the parser", time: { created: 1 } },
          ],
          cursor: {},
        })
      if ([`/api/session/${session.id}/inbox`, `/api/session/${session.id}/permission`].includes(url.pathname))
        return json({ data: [] })
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider")
        return json({ location, data: [{ id: "mai", integrationID: "mai", name: "mAI Code" }] })
      if (url.pathname === "/api/model") return json({ location, data: [model("gpt-5.6-sol", "GPT 5.6 Sol", 4)] })
      if (url.pathname === "/api/experimental/usage/limits")
        return json({
          location,
          data: {
            workspace: {
              id: "wrk_1",
              name: "Acme",
              usageURL: "https://mai-officiel.vercel.app/wrk_1/activity/overview",
            },
            budgets: [],
          },
        })
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Refactor the parser"))
  await setup.waitForFrame((frame) => frame.includes("mAI Code Go is active"))
  const frame = setup.captureCharFrame()
  expect(frame).toContain("Switch to an mAI Code Go model with")
  expect(frame).toContain("to continue.")
})

test("/usage lists the Go allowance above the Console limits once the workspace reports one", async () => {
  const session = {
    id: "ses_go_usage",
    projectID: "proj_test",
    location: { directory },
    title: "Go usage",
    agent: "build",
    model: { providerID: "mai-go", id: "glm-5-go" },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  const resetsAt = Date.parse("2026-11-01T00:00:00Z")
  const go = {
    rolling: { percent: 100, limited: true, resetsAt },
    weekly: { percent: 61.6, limited: false, resetsAt },
    monthly: { percent: 30, limited: false, resetsAt },
  }
  const open = async (withGo: boolean) => {
    await using state = await tmpdir()
    await using setup = await createAppFixture({
      width: 110,
      height: 30,
      state: state.path,
      args: { sessionID: session.id },
      config: { animations: false, tabs: { mode: "off" }, experimental: { "new-designs": true } },
      fetch: (url) => {
        if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
        if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
        if (url.pathname === `/api/session/${session.id}/message`)
          return json({
            data: [{ id: "msg_user", type: "user", text: "Refactor the parser", time: { created: 1 } }],
            cursor: {},
          })
        if ([`/api/session/${session.id}/inbox`, `/api/session/${session.id}/permission`].includes(url.pathname))
          return json({ data: [] })
        if (url.pathname === "/api/agent")
          return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
        if (url.pathname === "/api/provider")
          return json({ location, data: [{ id: "mai-go", integrationID: "mai", name: "MaiCode Go" }] })
        if (url.pathname === "/api/model")
          return json({ location, data: [{ ...model("glm-5-go", "GLM-5", 1), providerID: "mai-go" }] })
        if (url.pathname === "/api/experimental/usage/limits")
          return json({
            location,
            data: {
              workspace: {
                id: "wrk_1",
                name: "Acme",
                usageURL: "https://mai-officiel.vercel.app/wrk_1/activity/overview",
              },
              ...(withGo ? { go } : {}),
              budgets: [],
            },
          })
        return undefined
      },
    })
    await setup.ready
    await setup.waitForFrame((frame) => frame.includes("Refactor the parser"))
    await setup.mockInput.typeText("/usage")
    setup.mockInput.pressEnter()
    await setup.waitForFrame((frame) => frame.includes("Espace de travail : Acme"))
    return setup.captureCharFrame()
  }

  const on = await open(true)
  expect(on).toContain("Forfait mAI")
  expect(on).toMatch(/5 heures réinitialisation .+100% utilisé/)
  expect(on).toMatch(/Hebdomadaire réinitialisation .+62% utilisé/)
  expect(on).toMatch(/Mensuel réinitialisation .+30% utilisé/)
  expect(on).not.toContain("Aucune limite ne s’applique")
  // The prompt stays as it was: the allowance shows only in /usage.
  expect(on).not.toMatch(/Forfait mAI +\d+% utilisé/)

  const off = await open(false)
  expect(off).not.toContain("5 heures")
  expect(off).toContain("Aucune limite ne s’applique à vos modèles")
})

test("/usage shows real mAI AI usage (tokens, images, speech, storage) and session usage without Go windows", async () => {
  const session = {
    id: "ses_mai_usage",
    projectID: "proj_test",
    location: { directory },
    title: "mAI AI usage",
    agent: "build",
    model: { providerID: "mai", id: "gpt-5.6-sol" },
    cost: 0,
    tokens: { input: 1200, output: 800, reasoning: 200, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 2 },
  }
  const resetsAt = Date.parse("2026-12-20T12:00:00Z")
  await using state = await tmpdir()
  await using setup = await createAppFixture({
    width: 120,
    height: 36,
    state: state.path,
    args: { sessionID: session.id },
    config: { animations: false, tabs: { mode: "off" }, experimental: { "new-designs": true } },
    fetch: (url) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({
          data: [
            { id: "msg_user", type: "user", text: "Analyse ce fichier", time: { created: 1 } },
            {
              id: "msg_assistant",
              type: "assistant",
              agent: "build",
              model: session.model,
              content: [{ type: "text", text: "Voici l'analyse." }],
              cost: 0,
              tokens: { input: 1200, output: 800, reasoning: 200, cache: { read: 0, write: 0 } },
              time: { created: 2, completed: 3 },
            },
          ],
          cursor: {},
        })
      if ([`/api/session/${session.id}/inbox`, `/api/session/${session.id}/permission`].includes(url.pathname))
        return json({ data: [] })
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider")
        return json({ location, data: [{ id: "mai", integrationID: "mai", name: "mAI" }] })
      if (url.pathname === "/api/model") return json({ location, data: [model("gpt-5.6-sol", "GPT 5.6 Sol", 0)] })
      if (url.pathname === "/api/experimental/usage/limits")
        return json({
          location,
          data: {
            workspace: { id: "usr_42", name: "Plus · mAI", usageURL: "https://mai-officiel.vercel.app/settings" },
            mai: {
              tier: "Plus",
              ai: { tokensUsed: 450_000, limit: 10_000_000, percent: 5, resetsAt },
              images: { usedToday: 2, dailyLimit: 50, percent: 4 },
              speech: { tokensUsed: 1_500, limit: 100_000, percent: 2 },
              storage: { bytesUsed: 5_242_880, bytesLimit: 1_073_741_824, percent: 1, filesCount: 3, overLimit: false },
            },
            budgets: [],
          },
        })
      return undefined
    },
  })

  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Voici l'analyse."))
  await setup.mockInput.typeText("/usage")
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Compte mAI · Plus") && frame.includes("Session en cours"))

  const frame = setup.captureCharFrame()
  expect(frame).toContain("Utilisation de l'IA")
  expect(frame).toContain("5%")
  expect(frame).toContain("Génération d'images")
  expect(frame).toContain("4%")
  expect(frame).toContain("Audio & Synthèse vocale")
  expect(frame).toContain("2%")
  expect(frame).toContain("Stockage cloud")
  expect(frame).toContain("1%")
  expect(frame).not.toContain("450.0K")
  expect(frame).not.toContain("2 / 50")
  expect(frame).not.toContain("fichier")
  expect(frame).not.toContain("IA    ")
  expect(frame).toContain("2.2K jetons")
  expect(frame).not.toContain("5 heures")
  expect(frame).not.toContain("Mensuel")
}, 15_000)
