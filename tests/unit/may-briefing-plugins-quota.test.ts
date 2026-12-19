import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  daysBetweenLocalDates,
  selectBriefingTopicCountForBudget,
} from "@/lib/may/briefing";
import { mayIdempotencyKey } from "@/lib/may/contracts";
import { diffPluginSnapshots } from "@/lib/may/plugin-review";
import { getTierBriefingMaxTokens } from "@/lib/plans/tier-limits";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("May — Briefing quotidien, rattrapage et budgets", () => {
  it("calcule exactement l'écart en jours locaux pour décider d'un rattrapage unique", () => {
    expect(daysBetweenLocalDates("2026-05-10", "2026-05-10")).toBe(0);
    expect(daysBetweenLocalDates("2026-05-10", "2026-05-11")).toBe(1);
    expect(daysBetweenLocalDates("2026-05-10", "2026-05-15")).toBe(5);
  });

  it("respecte les budgets tokens briefing par forfait (Plus 2500 / Pro 3200 / Max 4000)", () => {
    expect(getTierBriefingMaxTokens("plus")).toBe(2500);
    expect(getTierBriefingMaxTokens("pro")).toBe(3200);
    expect(getTierBriefingMaxTokens("max")).toBe(4000);

    expect(selectBriefingTopicCountForBudget(2500)).toBe(4);
    expect(selectBriefingTopicCountForBudget(3200)).toBe(5);
    expect(selectBriefingTopicCountForBudget(4000)).toBe(6);
  });

  it("génère des clés d'idempotence déterministes pour chaque type de message proactif", () => {
    expect(mayIdempotencyKey.briefing("u1", "2026-05-10")).toBe(
      "may:briefing:u1:2026-05-10"
    );
    expect(mayIdempotencyKey.catchup("u1", "2026-05-05", "2026-05-10")).toBe(
      "may:catchup:u1:2026-05-05:2026-05-10"
    );
    expect(mayIdempotencyKey.quotaExhausted("u1", "2026-05-04")).toBe(
      "may:quota-exhausted:u1:2026-05-04"
    );
  });
});

describe("May — Revue des plugins et détection d'élargissement de permissions", () => {
  const baseApp = {
    appKey: "calendar-cloud",
    category: "productivity",
    description: "Gestion d'agenda cloud",
    enabled: true,
    installed: true,
    installedVersion: "1.0.0",
    name: "Agenda Cloud",
    pendingUpdateVersion: null,
    permissions: ["read" as const],
    recentErrors: 0,
    recentUses: 5,
    reviewStatus: "published",
    updateAvailable: false,
    version: "1.0.0",
  };

  it("reste silencieuse lorsqu'aucun changement utile n'est détecté", () => {
    const findings = diffPluginSnapshots({
      activeInterests: ["productivité"],
      current: { apps: [baseApp] },
      previous: { apps: [baseApp] },
    });
    expect(findings).toHaveLength(0);
  });

  it("détecte immédiatement un élargissement de permissions et impose une approbation", () => {
    const findings = diffPluginSnapshots({
      activeInterests: [],
      current: {
        apps: [
          {
            ...baseApp,
            permissions: ["read", "write", "personal_data"],
          },
        ],
      },
      previous: { apps: [baseApp] },
    });

    const expanded = findings.find(
      (f) => f.findingType === "permission_expanded"
    );
    expect(expanded).toBeDefined();
    expect(expanded?.severity).toBe("urgent");
    expect(expanded?.proposedAction?.requiresApproval).toBe(true);
  });

  it("détecte un plugin révoqué pour raison de sécurité et un plugin cassé", () => {
    const findings = diffPluginSnapshots({
      activeInterests: [],
      current: {
        apps: [
          {
            ...baseApp,
            recentErrors: 4,
            reviewStatus: "rejected",
          },
        ],
      },
      previous: { apps: [baseApp] },
    });

    expect(findings.some((f) => f.findingType === "security")).toBe(true);
    expect(findings.some((f) => f.findingType === "broken")).toBe(true);
  });

  it("suggère un nouveau plugin cloud correspondant à un centre d'intérêt actif", () => {
    const findings = diffPluginSnapshots({
      activeInterests: ["astronomie"],
      current: {
        apps: [
          baseApp,
          {
            ...baseApp,
            appKey: "sky-map",
            category: "science",
            description: "Éphémérides et observations d'astronomie en direct",
            installed: false,
            name: "Sky Map",
          },
        ],
      },
      previous: { apps: [baseApp] },
    });

    const suggestion = findings.find(
      (f) => f.findingType === "new_matching_interest"
    );
    expect(suggestion?.pluginName).toBe("Sky Map");
    expect(suggestion?.proposedAction?.requiresApproval).toBe(true);
  });
});

describe("May — Invariants SQL de la migration 0133_may_core.sql", () => {
  it("pose les index uniques singleton, briefing/jour et réactions ainsi que check-db-schema", () => {
    const migrationSql = readFileSync(
      path.join(ROOT, "lib/db/migrations/0133_may_core.sql"),
      "utf8"
    );
    expect(migrationSql).toContain("Chat_userId_may_key");
    expect(migrationSql).toContain("MayBriefing_userId_localDate_key");
    expect(migrationSql).toContain(
      "MayMessageReaction_messageId_actor_emoji_key"
    );
    expect(migrationSql).toContain("MayFeatureFlag");

    const schemaCheck = readFileSync(
      path.join(ROOT, "scripts/check-db-schema.mjs"),
      "utf8"
    );
    expect(schemaCheck).toContain("MaySettings");
    expect(schemaCheck).toContain("MayBriefing");
    expect(schemaCheck).toContain("MayMessageReaction");
  });
});
