import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getConnectorDefinition } from "@/lib/connectors/registry";
import { DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES } from "@/lib/may/contracts";
import { checkConnectorToolPolicy } from "@/lib/tools-platform/connector-policy";
import {
  evaluateToolAccess,
  isAlwaysAskEffect,
} from "@/lib/tools-platform/permissions";

describe("Matrice de permissions connecteurs (chat / agent / plan / may)", () => {
  it("autorise la lecture dans les 4 modes et refuse les écritures en Chat et Plan", () => {
    for (const mode of ["chat", "agent", "plan", "may"] as const) {
      const readRes = evaluateToolAccess({
        connectorId: "github",
        effects: ["read"],
        environments: ["cloud"],
        mode,
        modelSupportsTools: true,
        requiredPermissions: ["read"],
        runtime: "cloud",
      });
      expect(readRes.allowed).toBe(true);
      if (readRes.allowed) {
        expect(readRes.approvalPolicy).toBe("auto_read");
      }
    }

    const chatWrite = evaluateToolAccess({
      connectorId: "github",
      effects: ["write"],
      environments: ["cloud"],
      mode: "chat",
      modelSupportsTools: true,
      requiredPermissions: ["write"],
      runtime: "cloud",
    });
    expect(chatWrite).toEqual({
      allowed: false,
      reason: "chat_mutation_blocked",
    });

    const planWrite = evaluateToolAccess({
      connectorId: "github",
      effects: ["write"],
      environments: ["cloud"],
      mode: "plan",
      modelSupportsTools: true,
      requiredPermissions: ["write"],
      runtime: "cloud",
    });
    expect(planWrite).toEqual({
      allowed: false,
      reason: "mode_readonly_violation",
    });
  });

  it("garde toutes les catégories d'écriture May en opt-in strict (false par défaut)", () => {
    for (const value of Object.values(DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES)) {
      expect(value).toBe(false);
    }

    const defaultMayWrite = evaluateToolAccess({
      connectorId: "github",
      effects: ["write"],
      environments: ["cloud"],
      mayConnectorCategories: DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
      mode: "may",
      modelSupportsTools: true,
      requiredPermissions: ["write"],
      runtime: "cloud",
    });
    expect(defaultMayWrite).toEqual({
      allowed: true,
      approvalPolicy: "always_ask",
    });

    const optInMayWrite = evaluateToolAccess({
      connectorId: "github",
      effects: ["write"],
      environments: ["cloud"],
      mayConnectorCategories: {
        ...DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES,
        github: true,
      },
      mode: "may",
      modelSupportsTools: true,
      requiredPermissions: ["write"],
      runtime: "cloud",
    });
    expect(optInMayWrite).toEqual({
      allowed: true,
      approvalPolicy: "auto_write_may",
    });
  });

  it("force always_ask pour suppression, paiement, envoi externe, permissions et sécurité même avec opt-in", () => {
    expect(isAlwaysAskEffect(["delete"])).toBe(true);
    expect(isAlwaysAskEffect(["sensitive"])).toBe(true);
    expect(isAlwaysAskEffect(["write"], { isExternalSend: true })).toBe(true);
    expect(isAlwaysAskEffect(["write"], { isPayment: true })).toBe(true);
    expect(isAlwaysAskEffect(["write"], { isPermissionChange: true })).toBe(
      true
    );
    expect(isAlwaysAskEffect(["write"], { isSecurityChange: true })).toBe(true);

    for (const flags of [
      { isExternalSend: true },
      { isPayment: true },
      { isPermissionChange: true },
      { isSecurityChange: true },
    ]) {
      const res = evaluateToolAccess({
        connectorId: "github",
        effects: ["write"],
        environments: ["cloud"],
        ...flags,
        mayConnectorCategories: { github: true },
        mode: "may",
        modelSupportsTools: true,
        requiredPermissions: ["write"],
        runtime: "cloud",
        userPolicy: "session_allow",
      });
      expect(res).toEqual({ allowed: true, approvalPolicy: "always_ask" });
    }
  });

  it("garde les connecteurs officiels actifs et bloque customApps.runtime via son feature flag", () => {
    const officialDecision = checkConnectorToolPolicy({
      appId: "github",
      connectorId: "github",
      effects: ["read"],
      flags: {
        "connectors.canva": true,
        "connectors.cloudflare": true,
        "connectors.discord": true,
        "connectors.github": false,
        "connectors.google": true,
        "connectors.huggingface": true,
        "connectors.linear": true,
        "connectors.notion": true,
        "connectors.supabase": true,
        "connectors.syncCron": false,
        "connectors.todoist": true,
        "connectors.v2": false,
        "connectors.vercel": true,
        "customApps.runtime": true,
        "deepResearch.enabled": true,
      },
      mode: "chat",
      requiredPermissions: ["read"],
      sourceKind: "plugin",
      toolId: "getGithubRepositories",
      userId: "user-1",
    });
    expect(officialDecision.allowed).toBe(true);

    const communityDecision = checkConnectorToolPolicy({
      appId: "custom-app",
      effects: ["read"],
      flags: {
        "connectors.canva": true,
        "connectors.cloudflare": true,
        "connectors.discord": true,
        "connectors.github": true,
        "connectors.google": true,
        "connectors.huggingface": true,
        "connectors.linear": true,
        "connectors.notion": true,
        "connectors.supabase": true,
        "connectors.syncCron": false,
        "connectors.todoist": true,
        "connectors.v2": true,
        "connectors.vercel": true,
        "customApps.runtime": false,
        "deepResearch.enabled": true,
      },
      mode: "chat",
      requiredPermissions: ["read"],
      sourceKind: "community",
      toolId: "readCustomItem",
      userId: "user-1",
    });
    expect(communityDecision.allowed).toBe(false);
    if (!communityDecision.allowed) {
      expect(communityDecision.reason).toBe("connector_disabled");
    }
  });

  it("garantit l'absence d'outils interdits en v1 (merge/delete/push GitHub, send Gmail, env Vercel)", () => {
    const readJson = (rel: string) =>
      JSON.parse(readFileSync(join(process.cwd(), rel), "utf8")) as {
        tools: Array<{ id: string }>;
      };

    const githubIds = readJson(
      "lib/plugins/packs/dev/github/index.json"
    ).tools.map((t) => t.id.toLowerCase());
    expect(githubIds.some((id) => id.includes("merge"))).toBe(false);
    expect(githubIds.some((id) => id.includes("delete"))).toBe(false);
    expect(githubIds.some((id) => id.includes("push"))).toBe(false);

    const googleIds = readJson(
      "lib/plugins/packs/productivite/google/index.json"
    ).tools.map((t) => t.id.toLowerCase());
    expect(googleIds.some((id) => id.includes("send"))).toBe(false);

    const vercelIds = readJson(
      "lib/plugins/packs/infra/vercel/index.json"
    ).tools.map((t) => t.id.toLowerCase());
    expect(vercelIds.some((id) => id.includes("env"))).toBe(false);

    expect(getConnectorDefinition("google")?.services.map((s) => s.id)).toEqual(
      ["gmail", "calendar", "drive"]
    );
  });

  it("enregistre Discord, Cloudflare et Canva compatibles plan gratuit sans API payante Canva", () => {
    const discord = getConnectorDefinition("discord");
    const cloudflare = getConnectorDefinition("cloudflare");
    const canva = getConnectorDefinition("canva");

    expect(discord?.authModes).toEqual(["oauth", "token"]);
    expect(cloudflare?.authModes).toEqual(["oauth", "token"]);
    expect(canva?.authModes).toEqual(["oauth"]);

    const cloudflareManifest = JSON.parse(
      readFileSync(
        join(process.cwd(), "lib/plugins/packs/infra/cloudflare/index.json"),
        "utf8"
      )
    ) as {
      permissions: { writesUserData: boolean };
      tools: Array<{ effect: string }>;
    };
    expect(cloudflareManifest.permissions.writesUserData).toBe(false);
    expect(cloudflareManifest.tools.every((t) => t.effect === "read")).toBe(
      true
    );

    const canvaManifest = JSON.parse(
      readFileSync(
        join(process.cwd(), "lib/plugins/packs/productivite/canva/index.json"),
        "utf8"
      )
    ) as {
      tools: Array<{ id: string }>;
    };
    const canvaIds = canvaManifest.tools.map((t) => t.id.toLowerCase());
    expect(canvaIds.some((id) => id.includes("autofill"))).toBe(false);
    expect(canvaIds.some((id) => id.includes("brandtemplate"))).toBe(false);
    expect(canvaIds.some((id) => id.includes("svg"))).toBe(false);
  });
});
