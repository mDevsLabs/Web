import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildMayBriefingBrowserTools,
  buildMayComputerTools,
} from "@/lib/may/computer/tools";
import { DEFAULT_MAY_WRITE_CATEGORIES } from "@/lib/may/contracts";
import { buildMaySystemPrompt } from "@/lib/may/identity";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("Phase 7 & 8 — Outils modèle, prompt système et invariants UI", () => {
  it("expose exactement les 12 outils ordinateur au modèle May et uniquement computerbrowseropen aux briefings", () => {
    const gateWrite = vi.fn(async () => ({
      allowed: false as const,
      approvalId: "app-1",
      message: "Approbation demandée",
    }));
    const full = buildMayComputerTools({
      email: "user@example.com",
      gateWrite,
      runId: "run-1",
      tier: "pro",
      userId: "u-1",
    });

    expect(Object.keys(full).sort()).toEqual([
      "computerbrowserclick",
      "computerbrowserdownload",
      "computerbrowseropen",
      "computerbrowsersubmit",
      "computerbrowsertype",
      "computereraseworkspace",
      "computerfiledelete",
      "computerfilelist",
      "computerfileread",
      "computerfilesendtothread",
      "computerfilewrite",
      "computerterminalexec",
    ]);

    const briefingTools = buildMayBriefingBrowserTools({
      email: "user@example.com",
      tier: "pro",
      userId: "u-1",
    });
    expect(Object.keys(briefingTools)).toEqual(["computerbrowseropen"]);
  });

  it("exige une approbation May avant computerbrowsersubmit externe et computereraseworkspace", async () => {
    const gateWrite = vi.fn(async () => ({
      allowed: false as const,
      approvalId: "app-2",
      message: "Approbation requise",
    }));
    const tools = buildMayComputerTools({
      email: "user@example.com",
      gateWrite,
      runId: "run-2",
      tier: "max",
      userId: "u-2",
    });

    const submitRes = (await tools.computerbrowsersubmit.execute!(
      { url: "https://example.com/post" },
      {
        abortSignal: new AbortController().signal,
        context: {},
        messages: [],
        toolCallId: "tc-1",
      }
    )) as { approvalRequired?: boolean };
    expect(submitRes.approvalRequired).toBe(true);
    expect(gateWrite).toHaveBeenCalledWith(
      expect.objectContaining({ effect: "external_send" })
    );

    const eraseRes = (await tools.computereraseworkspace.execute!(
      { reason: "Nettoyage" },
      {
        abortSignal: new AbortController().signal,
        context: {},
        messages: [],
        toolCallId: "tc-2",
      }
    )) as { approvalRequired?: boolean };
    expect(eraseRes.approvalRequired).toBe(true);
    expect(gateWrite).toHaveBeenCalledWith(
      expect.objectContaining({ effect: "delete" })
    );
  });

  it("explique l'ordinateur dans le prompt système sans révéler de fournisseur ou VM", () => {
    const prompt = buildMaySystemPrompt({
      settings: {
        displayName: "May",
        emojiLevel: "balanced",
        frozenAt: null,
        graceEndsAt: null,
        lastOpenedDate: null,
        lifecycleState: "active",
        mayReactionsMode: "discreet",
        onboardingCompletedAt: null,
        proactivityLevel: "balanced",
        quotaAlertPercent: 80,
        responseLength: "balanced",
        timezone: "Europe/Paris",
        tone: "warm_natural",
        writeCategories: DEFAULT_MAY_WRITE_CATEGORIES,
      },
    });
    expect(prompt).toContain("ORDINATEUR DE MAY");
    expect(prompt).toContain("1 Go");
    expect(prompt).toContain("7 jours");
    expect(prompt).toContain("5 minutes");
    expect(prompt).toContain("CAPTCHA");
    expect(prompt.toLowerCase()).not.toContain("instabox");
  });

  it("garantit qu'aucune UI May/Paramètres n'expose Instabox, de terminal ou de bouton désactiver", () => {
    const mayShell = readFileSync(
      path.join(ROOT, "components/may/may-shell.tsx"),
      "utf8"
    );
    const mayTab = readFileSync(
      path.join(ROOT, "components/settings/may-tab.tsx"),
      "utf8"
    );
    const computerTab = readFileSync(
      path.join(ROOT, "components/settings/computer-tab.tsx"),
      "utf8"
    );
    const dataResetSections = readFileSync(
      path.join(ROOT, "components/settings/data-reset-sections.tsx"),
      "utf8"
    );
    expect(mayShell.toLowerCase()).not.toContain("instabox");
    expect(mayTab.toLowerCase()).not.toContain("instabox");
    expect(computerTab.toLowerCase()).not.toContain("instabox");
    expect(dataResetSections.toLowerCase()).not.toContain("instabox");
    expect(computerTab).toContain("/settings?tab=data#data-vm");
    expect(dataResetSections).toContain("MAY_COMPUTER_ERASE_CONFIRMATION");
    expect(mayTab).not.toContain("Désactiver l'ordinateur");
    expect(computerTab).not.toContain("Désactiver l'ordinateur");
    expect(dataResetSections).not.toContain("Désactiver l'ordinateur");
  });
});
