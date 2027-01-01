import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDeepLink } from "@/apps/desktop/src/deep-link";
import { AGENT_MODES } from "@/lib/agent/channel";
import { resolveChatExperience } from "@/lib/agent/mode-gate";
import {
  DEFAULT_MAY_WRITE_CATEGORIES,
  MAY_NEVER_AUTO_ACTIONS,
  MAY_NO_AI_REACTION_CARD_KINDS,
} from "@/lib/may/contracts";
import { isSensitiveInterestLabel } from "@/lib/may/interests";
import { canModeWriteSharedMemory } from "@/lib/may/memory";
import { isMayEventPushEligible } from "@/lib/may/notifications";
import { evaluateMayToolPermission } from "@/lib/may/permissions";
import { validateSingleUnicodeEmoji } from "@/lib/may/reactions";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("May — Accès, modes et invariants produit", () => {
  it("place May en 4e onglet dans l'ordre Chat | Agent | Plan | May", () => {
    expect(AGENT_MODES).toEqual(["chat", "agent", "plan", "may"]);
  });

  it("refuse May aux comptes Free sur Web ET sur Desktop (aucune exception Free Desktop)", () => {
    const webFree = resolveChatExperience({
      agentEnabled: true,
      isDesktop: false,
      mode: "may",
      tier: "free",
    });
    expect(webFree).toEqual({ reason: "plan", status: "blocked" });

    const desktopFree = resolveChatExperience({
      agentEnabled: true,
      isDesktop: true,
      mode: "may",
      tier: "free",
    });
    expect(desktopFree).toEqual({ reason: "plan", status: "blocked" });
  });

  it("autorise May pour Plus, Pro et Max en runtime cloud", () => {
    for (const tier of ["plus", "pro", "max"] as const) {
      const res = resolveChatExperience({
        agentEnabled: true,
        isDesktop: true,
        mode: "may",
        tier,
      });
      expect(res).toEqual({ status: "may" });
    }
  });

  it("n'expose jamais de nom de modèle ou fournisseur dans les composants UI May", () => {
    const collectFiles = (dir: string): string[] => {
      const results: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...collectFiles(fullPath));
        } else {
          results.push(fullPath);
        }
      }
      return results;
    };
    const files = [
      ...collectFiles(path.join(ROOT, "components/may")),
      ...collectFiles(path.join(ROOT, "components/settings/may")),
      path.join(ROOT, "components/settings/may-tab.tsx"),
    ];
    for (const file of files) {
      const content = readFileSync(file, "utf8").toLowerCase();
      expect(content, `${file} ne doit pas exposer nemotron`).not.toContain(
        "nemotron"
      );
      expect(content, `${file} ne doit pas exposer openrouter`).not.toContain(
        "openrouter"
      );
    }
  });

  it("autorise les liens profonds Desktop vers /may et refuse les chemins invalides", () => {
    expect(parseDeepLink("mai://open?path=/may?approval=abc")).toEqual({
      kind: "route",
      path: "/may?approval=abc",
    });
    expect(parseDeepLink("mai://open?path=/may?message=msg-1")).toEqual({
      kind: "route",
      path: "/may?message=msg-1",
    });
    expect(parseDeepLink("mai://open?path=/../etc/passwd")).toBeNull();
  });
});

describe("May — Permissions fail-closed et actions jamais automatiques", () => {
  it("autorise la lecture seule automatiquement", () => {
    const res = evaluateMayToolPermission({
      category: "memory",
      effect: "read",
      writeCategories: {
        computer: false,
        documents: false,
        mcp: false,
        memory: false,
        plugins: false,
        reminders: false,
        skills: false,
      },
    });
    expect(res.decision).toBe("allow");
  });

  it("applique la configuration par catégorie pour les écritures non destructives", () => {
    expect(
      evaluateMayToolPermission({
        category: "documents",
        effect: "write_non_destructive",
        writeCategories: { ...DEFAULT_MAY_WRITE_CATEGORIES, documents: true },
      }).decision
    ).toBe("allow");

    expect(
      evaluateMayToolPermission({
        category: "documents",
        effect: "write_non_destructive",
        writeCategories: { ...DEFAULT_MAY_WRITE_CATEGORIES, documents: false },
      }).decision
    ).toBe("require_approval");
  });

  it("impose une approbation pour toute action jamais-automatique même si la catégorie est activée", () => {
    for (const action of MAY_NEVER_AUTO_ACTIONS) {
      const res = evaluateMayToolPermission({
        category: "plugins",
        effect: action,
        writeCategories: DEFAULT_MAY_WRITE_CATEGORIES,
      });
      expect(res.decision).toBe("require_approval");
    }
  });

  it("fonctionne en fail-closed pour tout effet inconnu ou absent", () => {
    expect(
      evaluateMayToolPermission({
        category: "mcp",
        effect: "unknown",
        writeCategories: DEFAULT_MAY_WRITE_CATEGORIES,
      }).decision
    ).toBe("require_approval");

    expect(
      evaluateMayToolPermission({
        category: "mcp",
        effect: undefined,
        writeCategories: DEFAULT_MAY_WRITE_CATEGORIES,
      }).decision
    ).toBe("require_approval");
  });
});

describe("May — Mémoire partagée, intérêts sensibles, réactions et push", () => {
  it("interdit toute écriture mémoire depuis le mode Plan", () => {
    for (const action of ["add", "update", "delete"] as const) {
      const res = canModeWriteSharedMemory({ action, mode: "plan" });
      expect(res.allowed).toBe(false);
    }
  });

  it("exige approbation pour une suppression mémoire demandée par May", () => {
    const res = canModeWriteSharedMemory({
      action: "delete",
      mayWriteCategories: DEFAULT_MAY_WRITE_CATEGORIES,
      mode: "may",
    });
    expect(res.allowed).toBe(false);
    expect(res.requiresApproval).toBe(true);
  });

  it("valide strictement un seul emoji Unicode et refuse le texte libre", () => {
    expect(validateSingleUnicodeEmoji("❤️")).toBe("❤️");
    expect(validateSingleUnicodeEmoji("😂")).toBe("😂");
    expect(validateSingleUnicodeEmoji("🎉")).toBe("🎉");
    expect(validateSingleUnicodeEmoji("bonjour")).toBeNull();
    expect(validateSingleUnicodeEmoji("<script>")).toBeNull();
    expect(validateSingleUnicodeEmoji("❤️😂")).toBeNull();
    expect(validateSingleUnicodeEmoji("")).toBeNull();
  });

  it("interdit les réactions IA sur les cartes approbation, quota épuisé et gel", () => {
    expect(MAY_NO_AI_REACTION_CARD_KINDS.has("approval")).toBe(true);
    expect(MAY_NO_AI_REACTION_CARD_KINDS.has("quota_exhausted")).toBe(true);
    expect(MAY_NO_AI_REACTION_CARD_KINDS.has("frozen")).toBe(true);
    expect(MAY_NO_AI_REACTION_CARD_KINDS.has("task_result")).toBe(false);
  });

  it("refuse systématiquement les catégories sensibles en déduction d'intérêts", () => {
    expect(isSensitiveInterestLabel("diabète de type 2")).toBe(true);
    expect(isSensitiveInterestLabel("élections législatives")).toBe(true);
    expect(isSensitiveInterestLabel("religion catholique")).toBe(true);
    expect(isSensitiveInterestLabel("orientation sexuelle")).toBe(true);
    expect(isSensitiveInterestLabel("salaire et impôts")).toBe(true);
    expect(isSensitiveInterestLabel("12 rue de la Paix 75002")).toBe(true);

    expect(isSensitiveInterestLabel("astronomie")).toBe(false);
    expect(isSensitiveInterestLabel("TypeScript")).toBe(false);
    expect(isSensitiveInterestLabel("cuisine japonaise")).toBe(false);
  });

  it("réserve les notifications push aux événements urgents et au rattrapage", () => {
    expect(isMayEventPushEligible("urgent_approval")).toBe(true);
    expect(isMayEventPushEligible("plugin_security")).toBe(true);
    expect(isMayEventPushEligible("plugin_permission_expanded")).toBe(true);
    expect(isMayEventPushEligible("urgent_task")).toBe(true);
    expect(isMayEventPushEligible("catchup_after_absence")).toBe(true);
    expect(isMayEventPushEligible("non_urgent")).toBe(false);
  });
});
