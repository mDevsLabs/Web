import { describe, expect, test } from "bun:test"
import path from "node:path"
import { Document, Event, Info, type Entry } from "@mdevs/mai-schema/config"
import { ConfigPolicy } from "@mdevs/mai-schema/config/policy"
import { Permission } from "@mdevs/mai-core/permission"
import { Config } from "@mdevs/mai-core/config"
import { Environment, makeMemoryDriver } from "@mdevs/mai-core/environment/index"
import { Integration } from "@mdevs/mai-core/integration"
import { Machines } from "@mdevs/mai-core/machine/machines"
import { Workspace } from "@mdevs/mai-core/workspace"
import { ConfigPolicyPlugin } from "@mdevs/mai-core/config/plugin/policy"
import { ManagedPolicy } from "@mdevs/mai-core/managed-policy"
import { Bus } from "@mdevs/mai-core/bus"
import { Plugin } from "@mdevs/mai-core/plugin"
import { PluginHost } from "@mdevs/mai-core/plugin/host"
import { Provider } from "@mdevs/mai-core/provider"
import { Credential } from "@mdevs/mai-core/credential"
import { ConfigIntegration } from "@mdevs/mai-core/config/integration"
import { WebSearch } from "@mdevs/mai-core/websearch"
import { WebSearchExa } from "@mdevs/mai-core/plugin/websearch/exa"
import { WebSearchTinyFish } from "@mdevs/mai-core/plugin/websearch/tinyfish"
import { Effect, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { waitUntil } from "../lib/eventually"
import { testEffect } from "../lib/effect"
import { makeWorker } from "../fixture/machine-worker"
import { organizationPolicy } from "../fixture/policy"
import { PluginTestLayer } from "../plugin/fixture"

const it = testEffect(PluginTestLayer)
const decode = Schema.decodeUnknownSync(Info)

const document = (...policies: ConfigPolicy.Info[]) => new Document({ type: "document", info: decode({ policies }) })
const provider = (effect: ConfigPolicy.Effect, resource: string): ConfigPolicy.Info => ({
  action: "provider.use",
  resource,
  effect,
})
const tool = (effect: ConfigPolicy.Effect, resource: string): ConfigPolicy.Info => ({
  action: "tool.use",
  resource,
  effect,
})

const integration = (
  action: "integration.connect" | "integration.use",
  effect: ConfigPolicy.Effect,
  resource: string,
): ConfigPolicy.Info => ({ action, resource, effect })

// The MDM policy that requires one Console organization, as an admin would deploy it.
const orgID = "org_01M3CAP8H43Z49CER6NT0Y3ZF1"
const lockdown = () =>
  document(
    integration("integration.connect", "deny", "*"),
    integration("integration.connect", "allow", "mai"),
    integration("integration.use", "deny", "*"),
    integration("integration.use", "allow", `mai#${orgID}`),
  )

const consoleCredential = (org: string) =>
  Credential.OAuth.make({
    type: "oauth",
    methodID: Integration.MethodID.make("device"),
    access: "access",
    refresh: "refresh",
    expires: Number.MAX_SAFE_INTEGER,
    metadata: { accountID: "acc_personal", orgID: org },
  })

const addPlugin = Effect.fn(function* (entries: Entry[]) {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* ConfigPolicyPlugin.Plugin.effect(host).pipe(Effect.provide(Config.testLayer(entries)))
})

const evaluate = (
  entries: Entry[],
  action: string,
  resources: string[],
  effect: Permission.Rule["effect"] = "allow",
  options?: Permission.Policy.EvaluateOptions,
) => {
  const match = ManagedPolicy.toolPolicy(ManagedPolicy.statements(entries), { action, resources }, options)
  if (match?.effect === "deny") return { effect: "deny" as const, message: match.message }
  return { effect, message: undefined }
}

describe("ConfigPolicyPlugin.Plugin", () => {
  it.effect("preserves last-match precedence for tool.use without granting approvals", () =>
    Effect.sync(() => {
      const entries = [
        document(tool("deny", "shell:*"), tool("allow", "shell:git *"), tool("deny", "shell:git push *")),
      ]
      expect(evaluate(entries, "shell", ["git status"], "ask").effect).toBe("ask")
      expect(evaluate(entries, "shell", ["git push origin main"]).effect).toBe("deny")
      expect(evaluate(entries, "shell", ["ls"]).effect).toBe("deny")
      expect(evaluate(entries, "edit", ["notes.md"]).effect).toBe("allow")
    }),
  )

  it.effect("matches tool.use file policies without case where file systems ignore it by default", () =>
    Effect.sync(() => {
      const entries = [organizationPolicy([tool("deny", "read:*.env"), tool("deny", "shell:git push*")], "Acme")]
      const files = process.platform === "darwin" || process.platform === "win32"
      expect(evaluate(entries, "read", ["secrets.ENV"]).effect).toBe(files ? "deny" : "allow")
      // Commands keep their case outside Windows.
      expect(evaluate(entries, "shell", ["GIT PUSH origin dev"]).effect).toBe(
        process.platform === "win32" ? "deny" : "allow",
      )
    }),
  )

  it.effect("matches tool.use Windows machine file policies without case on any server", () =>
    Effect.sync(() => {
      const entries = [organizationPolicy([tool("deny", "read:win:C:/Secrets/*")], "Acme")]
      expect(evaluate(entries, "read", ["win:c:/secrets/token.txt"]).effect).toBe("deny")
      expect(evaluate(entries, "read", ["win:C:/Public/readme.md"]).effect).toBe("allow")
    }),
  )

  it.effect("follows Linux and Windows sandbox path case-sensitivity for unprefixed tool.use file policies", () =>
    Effect.gen(function* () {
      const linux = Environment.workspace(Workspace.ID.make("wrk_policy"), makeMemoryDriver())
      const linuxEntries = [
        organizationPolicy(
          [
            tool("deny", "read:src/*"),
            tool("allow", "read:src/public/*"),
            tool("deny", "read:docs:v2/*"),
            tool("allow", "read:docs:v2/public/*"),
          ],
          "Acme",
        ),
      ]
      const linuxOptions = yield* Permission.evaluateOptions.pipe(Effect.provideService(Environment.Service, linux))
      expect(evaluate(linuxEntries, "read", ["src/public/readme.md"], "allow", linuxOptions).effect).toBe("allow")
      expect(evaluate(linuxEntries, "read", ["src/PUBLIC/secret.md"], "allow", linuxOptions).effect).toBe("deny")
      expect(evaluate(linuxEntries, "read", ["docs:v2/PUBLIC/secret.ts"], "allow", linuxOptions).effect).toBe("deny")

      const win = Environment.workspace(Workspace.ID.make("wrk_win_policy"), {
        ...makeMemoryDriver(),
        options: { path: path.win32 },
      })
      const winEntries = [organizationPolicy([tool("deny", "read:src/secret.ts")], "Acme")]
      const winOptions = yield* Permission.evaluateOptions.pipe(Effect.provideService(Environment.Service, win))
      expect(evaluate(winEntries, "read", ["src/SECRET.ts"], "allow", winOptions).effect).toBe("deny")
    }),
  )

  it.effect("uses each paired machine's reported OS case-sensitivity for tool.use file policies", () =>
    Effect.gen(function* () {
      const entries = [
        organizationPolicy(
          [
            tool("deny", "read:mac:/Users/x/.ssh/*"),
            tool("deny", "read:box:/work/src/*"),
            tool("allow", "read:box:/work/src/public/*"),
          ],
          "Acme",
        ),
      ]
      const options = yield* Permission.evaluateOptions.pipe(
        Effect.provideService(Environment.Service, Environment.bare()),
      )
      const machines = yield* Machines.Service
      const pair = (name: string, os: "darwin" | "linux", home: string) =>
        Effect.gen(function* () {
          const id = yield* machines.add(name)
          const worker = yield* makeWorker({ connect: (c) => machines.connect(id, c) }, undefined, { os, home })
          yield* worker.restore
          return worker
        })
      const macWorker = yield* pair("mac", "darwin", "/Users/x")
      yield* pair("box", "linux", "/home/x")

      expect(evaluate(entries, "read", ["mac:/Users/x/.SSH/id_rsa"], "allow", options).effect).toBe("deny")
      yield* macWorker.cut
      expect(evaluate(entries, "read", ["mac:/Users/x/.SSH/id_rsa"], "allow", options).effect).toBe("deny")
      expect(evaluate(entries, "read", ["box:/work/src/public/readme.md"], "allow", options).effect).toBe("allow")
      expect(evaluate(entries, "read", ["box:/work/src/PUBLIC/secret.md"], "allow", options).effect).toBe("deny")
    }),
  )

  it.effect("filters plugin-provided providers with ordered wildcard policies", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      yield* catalog.transform((catalog) => {
        catalog.update(Provider.ID.openai, () => {})
        catalog.update(Provider.ID.anthropic, () => {})
        catalog.update(Provider.ID.make("company-internal"), () => {})
      })
      yield* addPlugin([
        document(provider("deny", "*"), provider("allow", "anthropic"), provider("allow", "company-*")),
      ])

      expect(yield* catalog.get(Provider.ID.openai)).toBeUndefined()
      expect(yield* catalog.get(Provider.ID.anthropic)).toBeDefined()
      expect(yield* catalog.get(Provider.ID.make("company-internal"))).toBeDefined()
    }),
  )

  it.effect("prevents project policy from overriding user-global policy", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      yield* catalog.transform((catalog) => catalog.update(Provider.ID.openai, () => {}))
      yield* addPlugin([document(provider("deny", "openai")), document(provider("allow", "openai"))])

      expect(yield* catalog.get(Provider.ID.openai)).toBeUndefined()
    }),
  )

  it.live("reloads changed policies", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      const bus = yield* Bus.Service
      const test = yield* Config.Test
      const plugin = yield* Plugin.Service
      const host = yield* PluginHost.make(plugin, "test")
      yield* catalog.transform((catalog) => catalog.update(Provider.ID.openai, () => {}))
      yield* ConfigPolicyPlugin.Plugin.effect(host)
      expect(yield* catalog.get(Provider.ID.openai)).toBeUndefined()

      yield* test.setEntries([document(provider("allow", "openai"))])
      yield* bus.publish(Event.Updated, {})
      yield* waitUntil(catalog.get(Provider.ID.openai).pipe(Effect.map((provider) => provider !== undefined)))
    }).pipe(Effect.provide(Config.testLayer([document(provider("deny", "openai"))]))),
  )

  it.effect("denies permissions matched as action:resource", () =>
    Effect.sync(() => {
      const entries = [document(tool("deny", "shell:git push *"))]

      expect(evaluate(entries, "shell", ["git push"])).toEqual({
        effect: "deny",
        message: "Blocked by configuration policy",
      })
      expect(evaluate(entries, "shell", ["git push origin main"])).toEqual({
        effect: "deny",
        message: "Blocked by configuration policy",
      })
      // Compound commands check several resources; any denied resource denies the operation.
      expect(evaluate(entries, "shell", ["git status", "git push"]).effect).toBe("deny")
      expect(evaluate(entries, "shell", ["git status"])).toEqual({ effect: "allow", message: undefined })
      expect(evaluate(entries, "edit", ["git push"])).toEqual({ effect: "allow", message: undefined })
    }),
  )

  it.effect("turns an ask into a deny but never grants", () =>
    Effect.sync(() => {
      const entries = [document(tool("deny", "webfetch:*"), tool("allow", "shell:*"))]

      expect(evaluate(entries, "webfetch", ["https://example.com"], "ask").effect).toBe("deny")
      expect(evaluate(entries, "shell", ["ls"], "ask").effect).toBe("ask")
    }),
  )

  it.effect("lets a later allow lift an earlier broad deny", () =>
    Effect.sync(() => {
      const entries = [document(tool("deny", "shell:*"), tool("allow", "shell:git status *"))]

      expect(evaluate(entries, "shell", ["git status --short"]).effect).toBe("allow")
      expect(evaluate(entries, "shell", ["rm -rf /"]).effect).toBe("deny")
    }),
  )

  it.effect("denies every permission with a bare wildcard", () =>
    Effect.sync(() => {
      const entries = [document(tool("deny", "*"))]

      expect(evaluate(entries, "question", ["*"]).effect).toBe("deny")
      expect(evaluate(entries, "read", ["/tmp/notes.txt"]).effect).toBe("deny")
      expect(evaluate(entries, "github_delete_repository", ["*"]).effect).toBe("deny")
    }),
  )

  it.effect("lets organization provider statements override authored documents", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      yield* catalog.transform((catalog) => {
        catalog.update(Provider.ID.openai, () => {})
        catalog.update(Provider.ID.anthropic, () => {})
        catalog.update(Provider.ID.mai, () => {})
      })
      yield* addPlugin([
        organizationPolicy([provider("deny", "*"), provider("allow", "mai")]),
        document(provider("allow", "anthropic")),
      ])

      expect(yield* catalog.get(Provider.ID.anthropic)).toBeUndefined()
      expect(yield* catalog.get(Provider.ID.openai)).toBeUndefined()
      expect(yield* catalog.get(Provider.ID.mai)).toBeDefined()
    }),
  )

  it.effect("lets an organization allow restore a provider denied by the user", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      yield* catalog.transform((catalog) => catalog.update(Provider.ID.openai, () => {}))
      yield* addPlugin([organizationPolicy([provider("allow", "openai")]), document(provider("deny", "openai"))])

      expect(yield* catalog.get(Provider.ID.openai)).toBeDefined()
    }),
  )

  for (const input of [
    { organization: "Acme", message: "Blocked by Acme's policy" },
    { organization: undefined, message: "Blocked by your organization's policy" },
  ])
    it.effect(`names the organization when its permission statement decides: ${input.organization}`, () =>
      Effect.sync(() => {
        const entries = [
          organizationPolicy([tool("deny", "shell:sudo *")], input.organization),
          document(tool("allow", "shell:*")),
        ]

        expect(evaluate(entries, "shell", ["sudo ls"])).toEqual({ effect: "deny", message: input.message })
        expect(evaluate(entries, "shell", ["ls"]).effect).toBe("allow")
      }),
    )

  it.live("rebuilds the catalog when the organization's policy changes", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      const bus = yield* Bus.Service
      const test = yield* Config.Test
      const host = yield* PluginHost.make(yield* Plugin.Service, "test")
      const mai = Integration.ID.make("mai")
      yield* catalog.transform((catalog) => catalog.update(Provider.ID.mai, () => {}))
      yield* ConfigPolicyPlugin.Plugin.effect(host)
      expect(yield* catalog.get(Provider.ID.mai)).toBeDefined()

      yield* test.integration?.(mai, organizationPolicy([provider("deny", "mai")])) ?? Effect.void
      yield* bus.publish(Event.Updated, {})
      yield* waitUntil(catalog.get(Provider.ID.mai).pipe(Effect.map((provider) => provider === undefined)))

      yield* test.integration?.(mai, undefined) ?? Effect.void
      yield* bus.publish(Event.Updated, {})
      yield* waitUntil(catalog.get(Provider.ID.mai).pipe(Effect.map((provider) => provider !== undefined)))
    }).pipe(Effect.provide(Config.testLayer())),
  )
})

describe("integration policy", () => {
  it.live("requires one Console organization through MDM policy alone", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      const credentials = yield* Credential.Service
      const websearch = yield* WebSearch.Service
      const host = yield* PluginHost.make(yield* Plugin.Service, "test")
      const search = (id: string) => ({
        id: WebSearch.ID.make(id),
        name: id,
        execute: () => Effect.succeed([]),
      })
      yield* catalog.transform((catalog) => {
        // The signed-out free tier enables MaiCode without any connection.
        catalog.update(Provider.ID.mai, (provider) => {
          provider.activation = "enabled"
        })
        // An env API key: Anthropic's integration with no account.
        catalog.update(Provider.ID.anthropic, (provider) => {
          provider.activation = "enabled"
        })
        // A provider authored in mai.json.
        catalog.update(Provider.ID.make("my-llm"), (provider) => {
          provider.activation = "enabled"
        })
        // A provider the Console organization supplies.
        catalog.update(Provider.ID.make("acme-gateway"), (provider) => {
          provider.integrationID = Integration.ID.make("mai")
        })
      })
      yield* websearch.transform((editor) => {
        editor.add(search("mai"))
        editor.add(search("exa"))
      })
      yield* ConfigPolicyPlugin.Plugin.effect(host)
      const available = () =>
        catalog.all().pipe(Effect.map((providers) => providers.map((item): string => item.id).toSorted()))
      const searches = () =>
        websearch.providers().pipe(Effect.map((providers) => providers.map((item): string => item.id).toSorted()))

      // Signed out: everything, including the free tier, is denied.
      expect(yield* available()).toEqual([])
      expect(yield* searches()).toEqual([])

      // A personal Console account is a different account of the same integration.
      const personal = yield* credentials.create({
        integrationID: Integration.ID.make("mai"),
        value: consoleCredential("org_personal"),
      })
      expect(yield* available()).toEqual([])

      // Only the required organization's connection works (seul mAI reste autorisé par défaut).
      yield* credentials.create({ integrationID: Integration.ID.make("mai"), value: consoleCredential(orgID) })
      yield* waitUntil(available().pipe(Effect.map((ids) => ids.length > 0)))
      expect(yield* available()).toEqual(["mai"])
      expect(yield* searches()).toEqual(["mai"])

      // Switching back to the personal account revokes it again.
      yield* credentials.activate(personal.id)
      yield* waitUntil(available().pipe(Effect.map((ids) => ids.length === 0)))
      expect(yield* searches()).toEqual([])
    }).pipe(Effect.provide(Config.testLayer([lockdown()]))),
  )

  it.effect("keeps an integration's account out of a bare-ID allow", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      const credentials = yield* Credential.Service
      yield* credentials.create({
        integrationID: Integration.ID.make("mai"),
        value: consoleCredential("org_other"),
      })
      yield* catalog.transform((catalog) => {
        catalog.update(Provider.ID.mai, () => {})
        catalog.update(Provider.ID.anthropic, () => {})
      })
      yield* addPlugin([
        document(
          integration("integration.use", "deny", "*"),
          integration("integration.use", "allow", "anthropic"),
          integration("integration.use", "allow", "mai"),
          // Autorise explicitement anthropic dans ce test unitaire pour isoler l'évaluation integration.use
          // malgré le verrouillage par défaut `provider.use: deny * / allow mai`.
          provider("allow", "anthropic"),
        ),
      ])
      expect(yield* catalog.get(Provider.ID.anthropic)).toBeDefined()
      // `mai` names only account-less use; a connected account needs `mai#*` or its own ID.
      expect(yield* catalog.get(Provider.ID.mai)).toBeUndefined()
    }),
  )

  for (const effect of ["allow", "deny"] as const)
    it.effect(`decides a well-known origin's providers by the origin: ${effect}`, () =>
      Effect.gen(function* () {
        const catalog = yield* Provider.Service
        const origin = Integration.ID.make("https://ai.acme.com")
        yield* catalog.transform((catalog) => {
          catalog.update(Provider.ID.make("acme-gateway"), (provider) => {
            provider.activation = "enabled"
          })
          catalog.update(Provider.ID.make("my-llm"), (provider) => {
            provider.activation = "enabled"
          })
        })
        yield* addPlugin([
          document(
            integration("integration.use", "deny", "*"),
            integration("integration.use", effect, "https://ai.acme.com"),
            provider("allow", "acme-gateway"),
          ),
          new ConfigIntegration.WellKnownDocument({
            type: "document",
            integrationID: origin,
            info: decode({
              providers: { "acme-gateway": { package: "@mdevs/mai-ai/providers/openai-compatible", models: {} } },
            }),
          }),
          new Document({
            type: "document",
            info: decode({
              providers: { "my-llm": { package: "@mdevs/mai-ai/providers/openai-compatible", models: {} } },
            }),
          }),
        ])
        expect(yield* catalog.get(Provider.ID.make("acme-gateway"))).toEqual(
          effect === "allow" ? expect.anything() : undefined,
        )
        expect(yield* catalog.get(Provider.ID.make("my-llm"))).toBeUndefined()
      }),
    )

  it.effect("removes built-in and plugin web search providers that websearch.use denies", () =>
    Effect.gen(function* () {
      const websearch = yield* WebSearch.Service
      const host = yield* PluginHost.make(yield* Plugin.Service, "test")
      // TinyFish needs no API key, so it is offered until a policy removes it.
      yield* Effect.all([WebSearchExa.Plugin.effect(host), WebSearchTinyFish.Plugin.effect(host)]).pipe(
        Effect.provide(FetchHttpClient.layer),
      )
      yield* host.websearch.transform((editor) =>
        editor.add({ id: WebSearch.ID.make("acme-search"), name: "Acme Search", execute: () => Effect.succeed([]) }),
      )
      yield* addPlugin([
        document(
          { action: "websearch.use", resource: "*", effect: "deny" },
          { action: "websearch.use", resource: "exa", effect: "allow" },
        ),
      ])
      expect((yield* websearch.providers()).map((item): string => item.id)).toEqual(["exa"])
    }),
  )

  it.effect("converts legacy statements in Console config before enforcement sees them", () =>
    Effect.sync(() => {
      const remote = Schema.decodeUnknownSync(ConfigIntegration.Remote)({
        policies: [
          { action: "integration.use", resource: "mcp:*", effect: "deny" },
          { action: "integration.use", resource: "skill:deploy", effect: "deny" },
          { action: "future.action", resource: "*", effect: "deny" },
        ],
      })
      expect(remote.policies).toEqual([
        { action: "mcp.use", resource: "*", effect: "deny" },
        { action: "skill.use", resource: "deploy", effect: "deny" },
      ])
    }),
  )

  it.effect("refuse tout fournisseur tiers par défaut tout en autorisant mai", () =>
    Effect.gen(function* () {
      const catalog = yield* Provider.Service
      yield* catalog.transform((catalog) => {
        catalog.update(Provider.ID.mai, () => {})
        catalog.update(Provider.ID.anthropic, () => {})
      })
      yield* addPlugin([])
      expect(yield* catalog.get(Provider.ID.mai)).toBeDefined()
      expect(yield* catalog.get(Provider.ID.anthropic)).toBeUndefined()
    }),
  )
})

describe("ManagedPolicy", () => {
  test("matches toolPolicy and saveDenied against resource aliases without aliasing save patterns", () => {
    const options: Permission.Policy.EvaluateOptions = {
      caseInsensitive: false,
      aliases: (resource) => {
        if (resource === "secret.json") return ["/project/secret.json"]
        if (resource === "public/note.md") return ["/project/public/note.md"]
        if (resource === "../other/secret.json") return ["/other/secret.json"]
        if (resource === "id_rsa") return ["/home/user/.ssh/id_rsa"]
        if (resource === "win.txt") return ["C:/project/win.txt"]
        if (resource === "*") return ["/project/*"]
        if (resource === "gpu:*") return ["/project/gpu:*"]
        return []
      },
    }
    const sameDoc = [
      document(
        tool("deny", "edit:/project/*"),
        tool("allow", "edit:/project/public/*"),
        tool("deny", "read:*/.ssh/*"),
        tool("deny", "read:c:/PROJECT/win.txt"),
        { action: "experimental.tool.auto", resource: "read:/project/secret.json", effect: "deny" },
        { action: "experimental.tool.auto", resource: "read:/other/secret.json", effect: "deny" },
        { action: "experimental.permission.save", resource: "edit:/project/*", effect: "deny" },
        { action: "experimental.permission.save", resource: "edit:/project/public/*", effect: "allow" },
        { action: "experimental.permission.save", resource: "edit:literal-save", effect: "deny" },
      ),
    ]
    const statements = ManagedPolicy.statements(sameDoc)
    expect(ManagedPolicy.toolPolicy(statements, { action: "edit", resources: ["secret.json"] }, options)?.effect).toBe(
      "deny",
    )
    expect(
      ManagedPolicy.toolPolicy(statements, { action: "edit", resources: ["public/note.md"] }, options),
    ).toBeUndefined()
    expect(ManagedPolicy.toolPolicy(statements, { action: "read", resources: ["id_rsa"] }, options)?.effect).toBe(
      "deny",
    )
    expect(ManagedPolicy.toolPolicy(statements, { action: "read", resources: ["win.txt"] }, options)?.effect).toBe(
      "deny",
    )
    expect(ManagedPolicy.toolPolicy(statements, { action: "read", resources: ["secret.json"] }, options)).toEqual({
      effect: "ask",
      message: undefined,
    })
    expect(
      ManagedPolicy.toolPolicy(statements, { action: "read", resources: ["../other/secret.json"] }, options),
    ).toEqual({
      effect: "ask",
      message: undefined,
    })
    expect(
      ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["secret.json"], save: ["*"] }, options),
    ).toBe(true)
    expect(ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["*"], save: ["*"] }, options)).toBe(true)
    // `save` entries stay verbatim so wildcard patterns are not rewritten through resource aliases.
    expect(
      ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["other.md"], save: ["*"] }, options),
    ).toBe(false)
    expect(
      ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["other.md"], save: ["gpu:*"] }, options),
    ).toBe(false)
    expect(
      ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["other.md"], save: ["secret.json"] }, options),
    ).toBe(false)
    expect(
      ManagedPolicy.saveDenied(
        statements,
        { action: "edit", resources: ["other.md"], save: ["literal-save"] },
        options,
      ),
    ).toBe(true)
    expect(
      ManagedPolicy.saveDenied(statements, { action: "edit", resources: ["public/note.md"], save: ["*"] }, options),
    ).toBe(false)

    const ordered = ManagedPolicy.statements([
      organizationPolicy([tool("deny", "edit:/project/*")], "Acme"),
      document(tool("allow", "edit:secret.json"), tool("allow", "edit:/project/secret.json")),
    ])
    expect(ManagedPolicy.toolPolicy(ordered, { action: "edit", resources: ["secret.json"] }, options)).toMatchObject({
      effect: "deny",
      message: "Blocked by Acme's policy",
    })
  })
})
