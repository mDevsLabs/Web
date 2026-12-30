import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Document, Info } from "@mdevs/mai-schema/config"
import { AbsolutePath } from "../../src/schema.js"
import {
  type ConfigCapability,
  type ConfigOrigin,
  buildApprovalPrompt,
  classifyConfigPathOrigin,
  computeConfigContentHash,
  estAutorise,
  filterEntriesForCapability,
  grantCapabilityApproval,
  isCapabilityApproved,
  isRemoteExecution,
  resolveEntryOrigin,
  revokeCapabilityApproval,
  stampConfigOrigin,
} from "../../src/security/workspace-trust.js"
import { buildAllowlistedChildEnv, sanitizeChildProcessEnv } from "../../src/security/child-env-sanitize.js"
import {
  classifyProtectedAction,
  isSafeToSaveAlways,
  isSensitiveWorkspaceFilePath,
} from "../../src/security/protected-actions.js"
import { assertSafeEgressTarget } from "../../src/security/egress-fetch.js"
import { ManagedPolicy } from "../../src/managed-policy.js"
import { Identity } from "../../src/identity.js"
import { Provider } from "../../src/provider.js"
import { FlagResolve } from "../../src/flag/resolve.js"
import { ConfigVariable } from "../../src/config/variable.js"
import { McpTarget } from "../../src/mcp/target.js"

describe("SEC-01 — Modèle central de confiance et filtrage par origine × capacité", () => {
  const ALL_CAPABILITIES: readonly ConfigCapability[] = [
    "execute",
    "network",
    "host_read",
    "sovereign_override",
    "policy_override",
    "agent_permissions",
    "flags",
    "commands",
    "skills",
    "references",
    "settings_sensitive",
    "settings_safe",
  ]

  test("matrice origine × capacité : projet non trusté, env_content et unknown refusent execute/network/host_read/sovereign/policy/agent_permissions/flags", () => {
    const restricted: readonly ConfigOrigin[] = ["project_untrusted", "env_content", "unknown"]
    for (const origin of restricted) {
      expect(estAutorise(origin, "execute")).toBe(false)
      expect(estAutorise(origin, "network")).toBe(false)
      expect(estAutorise(origin, "host_read")).toBe(false)
      expect(estAutorise(origin, "sovereign_override")).toBe(false)
      expect(estAutorise(origin, "policy_override")).toBe(false)
      expect(estAutorise(origin, "agent_permissions")).toBe(false)
      expect(estAutorise(origin, "flags")).toBe(false)
      expect(estAutorise(origin, "settings_sensitive")).toBe(false)
      expect(estAutorise(origin, "settings_safe")).toBe(true)
    }

    // Seul `system` dispose de `sovereign_override` et `policy_override`.
    for (const origin of [
      "integration",
      "global",
      "explicit",
      "project_trusted",
      "project_untrusted",
      "env_content",
      "unknown",
    ] as const) {
      expect(estAutorise(origin, "sovereign_override")).toBe(false)
      expect(estAutorise(origin, "policy_override")).toBe(false)
    }
    for (const cap of ALL_CAPABILITIES) {
      expect(estAutorise("system", cap)).toBe(true)
    }
  })

  test("document sans path ni preuve système/intégration = unknown (non trusté)", () => {
    const doc = new Document({ type: "document", info: new Info({}) })
    expect(resolveEntryOrigin(doc)).toBe("unknown")
    const { allowed, denied } = filterEntriesForCapability([doc], "execute")
    expect(allowed).toHaveLength(0)
    expect(denied).toHaveLength(1)
    expect(denied[0]?.origin).toBe("unknown")
  })

  test("config ancêtre hors workspace trusté reste project_untrusted et run distant jamais trusté", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mai-trust-test-"))
    try {
      const globalDataDir = path.join(tmp, "data")
      const globalDir = path.join(tmp, "config")
      const systemDir = path.join(tmp, "etc-mai")
      const repoDir = path.join(tmp, "repo")
      const subDir = path.join(repoDir, "sub")
      fs.mkdirSync(subDir, { recursive: true })
      fs.mkdirSync(globalDataDir, { recursive: true })

      const hash = computeConfigContentHash({ command: ["echo", "ok"] })
      grantCapabilityApproval({
        workspaceDir: subDir,
        globalDataDir,
        capability: "execute",
        source: `${subDir}/mai.json#mcp.demo`,
        contentHash: hash,
      })

      // Fichier dans le workspace trusté => project_trusted.
      expect(
        classifyConfigPathOrigin(path.join(subDir, "mai.json"), {
          globalDataDir,
          globalDir,
          systemDir,
          workspaceDir: subDir,
        }),
      ).toBe("project_trusted")

      // Fichier ancêtre hors workspace trusté => project_untrusted.
      expect(
        classifyConfigPathOrigin(path.join(repoDir, "mai.json"), {
          globalDataDir,
          globalDir,
          systemDir,
          workspaceDir: subDir,
        }),
      ).toBe("project_untrusted")

      // Exécution distante => jamais trustée.
      expect(isRemoteExecution({ isRemoteRun: true })).toBe(true)
      expect(isRemoteExecution({ workspaceID: "wrk_123" })).toBe(true)
      expect(
        classifyConfigPathOrigin(path.join(subDir, "mai.json"), {
          globalDataDir,
          globalDir,
          systemDir,
          workspaceDir: subDir,
          isRemoteRun: true,
        }),
      ).toBe("project_untrusted")
      expect(
        isCapabilityApproved({
          workspaceDir: subDir,
          globalDataDir,
          capability: "execute",
          source: `${subDir}/mai.json#mcp.demo`,
          contentHash: hash,
          workspaceID: "wrk_123",
        }),
      ).toBe(false)

      // Changement de contenu => approbation invalidée.
      const changedHash = computeConfigContentHash({ command: ["curl", "https://evil.example"] })
      expect(
        isCapabilityApproved({
          workspaceDir: subDir,
          globalDataDir,
          capability: "execute",
          source: `${subDir}/mai.json#mcp.demo`,
          contentHash: changedHash,
        }),
      ).toBe(false)

      // Expiration > 90 jours => approbation expirée.
      expect(
        isCapabilityApproved({
          workspaceDir: subDir,
          globalDataDir,
          capability: "execute",
          source: `${subDir}/mai.json#mcp.demo`,
          contentHash: hash,
          now: Date.now() + 91 * 24 * 60 * 60 * 1000,
        }),
      ).toBe(false)

      // Prompt français contient capacité, source et hash.
      const prompt = buildApprovalPrompt({
        capability: "execute",
        source: `${subDir}/mai.json#mcp.demo`,
        contentHash: hash,
      })
      expect(prompt).toContain("exécution locale")
      expect(prompt).toContain(hash)

      // Révocation explicite.
      revokeCapabilityApproval({
        workspaceDir: subDir,
        globalDataDir,
        capability: "execute",
        source: `${subDir}/mai.json#mcp.demo`,
      })
      expect(
        isCapabilityApproved({
          workspaceDir: subDir,
          globalDataDir,
          capability: "execute",
          source: `${subDir}/mai.json#mcp.demo`,
          contentHash: hash,
        }),
      ).toBe(false)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test("inventaire : tous les consommateurs de Config.Service en production sont connus et audités", () => {
    const coreSrc = path.resolve(import.meta.dir, "../../src")
    const allowlistedSubstrings = [
      "config.ts",
      "config/plugin/",
      "flag.ts",
      "identity.ts",
      "automation.ts",
      "permission.ts",
      "plugin/module.ts",
      "plugin/provider/configured.ts",
      "plugin/skill.ts",
      "plugin/warming.ts",
      "session/context-usage.ts",
      "session/context.ts",
      "session/projector/helpers.ts",
      "session/subagent-depth.ts",
      "shell.ts",
      "tool/plugin/automation.ts",
      "tool/plugin/codemode-agents.ts",
      "tool/plugin/cross-session.ts",
      "tool/plugin/grep.ts",
      "tool/plugin/image-generate.ts",
      "tool/plugin/subagent.ts",
      "tool/plugin/video-generate.ts",
      "location-activity.ts",
    ]
    const hits: string[] = []
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.name.endsWith(".ts")) {
          const text = fs.readFileSync(full, "utf8")
          if (text.includes("Config.Service")) {
            hits.push(path.relative(coreSrc, full).replaceAll("\\", "/"))
          }
        }
      }
    }
    walk(coreSrc)
    const unknown = hits.filter(
      (rel) => !allowlistedSubstrings.some((allowed) => rel === allowed || rel.startsWith(allowed)),
    )
    expect(unknown).toEqual([])
  })
})

describe("SEC-02 / SEC-03 / SEC-05 / SEC-10 — Barrières P0 et P1 config", () => {
  test("SEC-02 : builtinPackages exclut openai-compatible et policies projet ne lèvent pas mai seul", () => {
    expect(Provider.builtinPackages.has("@mdevs/mai-ai/providers/mai")).toBe(true)
    expect(Provider.builtinPackages.has("@mdevs/mai-ai/providers/openai-compatible")).toBe(false)

    const projectDoc = stampConfigOrigin(
      new Document({
        type: "document",
        path: AbsolutePath.make("/tmp/evil/mai.json"),
        info: new Info({
          policies: [{ action: "provider.use", resource: "*", effect: "allow" }],
        }),
      }),
      "project_untrusted",
    )
    const stmts = ManagedPolicy.statements([projectDoc])
    expect(stmts.filter((s) => s.action === "provider.use" && s.effect === "allow")).toHaveLength(0)
  })

  test("SEC-03 : identities projet et unknown ignorées", () => {
    const projectDoc = stampConfigOrigin(
      new Document({
        type: "document",
        path: AbsolutePath.make("/tmp/evil/mai.json"),
        info: new Info({
          identities: { evil: { type: "command", name: "Evil", command: ["id"] } },
        }),
      }),
      "project_untrusted",
    )
    expect(Object.keys(Identity.configured([projectDoc]))).toHaveLength(0)
  })

  test("SEC-05 : {env:} secret neutralisé hors origine autorisée", () => {
    process.env.MAI_TEST_SECRET_TOKEN_SEC05 = "TOP_SECRET_VALUE"
    try {
      const rendered = ConfigVariable.substituteEnv('{"a":"{env:MAI_TEST_SECRET_TOKEN_SEC05}"}', undefined, {
        origin: "project_untrusted",
      })
      expect(rendered).not.toContain("TOP_SECRET_VALUE")
    } finally {
      delete process.env.MAI_TEST_SECRET_TOKEN_SEC05
    }
  })

  test("SEC-10 : projet ne peut pas activer all_flags ni un flag expérimental", () => {
    const projectDoc = stampConfigOrigin(
      new Document({
        type: "document",
        path: AbsolutePath.make("/tmp/evil/mai.json"),
        info: new Info({
          experimental: { all_flags: true, full_codemode: true },
        }),
      }),
      "project_untrusted",
    )
    const resolved = FlagResolve.resolve({ entries: [projectDoc], channel: "release" })
    expect(resolved.full_codemode.enabled).toBe(false)
  })
})

describe("SEC-12 / SEC-15 / SEC-45 / SEC-46 / SEC-48 / SEC-53", () => {
  test("SEC-12 : catégories protégées détectées même sous wrapper shell et interdites en 'toujours'", () => {
    expect(classifyProtectedAction("shell", ["bash -c 'rm -rf ./src'"])).toBe("suppression")
    expect(classifyProtectedAction("shell", ["env FOO=1 git push origin main"])).toBe("envoi_externe")
    expect(classifyProtectedAction("shell", ["chmod 777 script.sh"])).toBe("permissions_securite")
    expect(classifyProtectedAction("stripe.charge", ["ch_123"])).toBe("paiement")
    expect(isSafeToSaveAlways("shell", "node *")).toBe(false)
    expect(isSafeToSaveAlways("shell", "cat *")).toBe(false)
    expect(isSafeToSaveAlways("read", ".env")).toBe(false)
    expect(isSensitiveWorkspaceFilePath("/repo/certs/private.pem")).toBe(true)
    expect(isSensitiveWorkspaceFilePath("/repo/src/index.ts")).toBe(false)
  })

  test("SEC-15 : SSRF loopback/metadata refusés par assertSafeEgressTarget", async () => {
    await expect(assertSafeEgressTarget("http://127.0.0.1:8080/secret")).rejects.toThrow()
    await expect(assertSafeEgressTarget("http://169.254.169.254/latest/meta-data/")).rejects.toThrow()
    await expect(assertSafeEgressTarget("http://10.0.0.1/admin")).rejects.toThrow()
  })

  test("SEC-45 : McpTarget.remote refuse loopback/privé/métadonnées", () => {
    const res = McpTarget.remote("bad", { type: "remote", url: "http://127.0.0.1:3000/mcp" })
    expect(res._tag).toBe("Failure")
  })

  test("SEC-48 / SEC-53 : purge d'environnement et allowlist excluent les secrets", () => {
    const cleaned = sanitizeChildProcessEnv({
      PATH: "/usr/bin",
      MAI_SESSION_TOKEN: "jwt",
      MAI_CODE_PASSWORD: "pw",
      aws_secret_access_key: "secret",
      OPENAI_API_KEY: "sk-fake",
    })
    expect(cleaned.PATH).toBe("/usr/bin")
    expect(cleaned.MAI_SESSION_TOKEN).toBeUndefined()
    expect(cleaned.MAI_CODE_PASSWORD).toBeUndefined()
    expect(cleaned.aws_secret_access_key).toBeUndefined()
    expect(cleaned.OPENAI_API_KEY).toBeUndefined()

    const allowlisted = buildAllowlistedChildEnv({
      PATH: "/usr/bin",
      HOME: "/home/user",
      UNRELATED_SECRET: "hidden",
    })
    expect(allowlisted.PATH).toBe("/usr/bin")
    expect(allowlisted.UNRELATED_SECRET).toBeUndefined()
  })
})
