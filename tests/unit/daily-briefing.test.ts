import { describe, expect, it } from "vitest";
import {
  buildBriefingPageTitle,
  composeDailyBriefingMarkdown,
  DAILY_BRIEFING_PROMPT_MARKER,
  isDailyBriefingSchedule,
} from "@/lib/planning/daily-briefing-pure";

describe("Lot E — Preset Briefing quotidien (template, déduplication date, fuseau)", () => {
  it("identifie le preset via son marqueur et calcule un titre unique par jour dans le fuseau", () => {
    expect(
      isDailyBriefingSchedule({
        prompt: `${DAILY_BRIEFING_PROMPT_MARKER} Briefing`,
      })
    ).toBe(true);
    expect(isDailyBriefingSchedule({ prompt: "Bonjour" })).toBe(false);

    // 23:30 UTC le 10 juin = 01:30 le 11 juin à Europe/Paris
    const lateUtc = new Date("2026-06-10T23:30:00.000Z");
    expect(buildBriefingPageTitle(lateUtc, "Europe/Paris")).toBe(
      "Briefing du 2026-06-11"
    );
    expect(buildBriefingPageTitle(lateUtc, "America/New_York")).toBe(
      "Briefing du 2026-06-10"
    );
  });

  it("compose une Page Markdown complète et bornée sans accorder de récompense Quizzly", () => {
    const md = composeDailyBriefingMarkdown({
      alerts: [
        {
          preview: [{ title: "Sortie Next 16", url: "https://nextjs.org" }],
          query: "Next.js 16",
        },
      ],
      date: new Date("2026-06-11T06:00:00.000Z"),
      maxChars: 2000,
      memories: [
        { content: "Préférer des résumés concis", isImportant: true },
        { content: "Projet mAI", isImportant: false },
      ],
      quizzlyQuests: [
        { completed: false, label: "Terminer 1 quiz", progress: 0, target: 1 },
      ],
      tasks: [
        {
          scheduledAt: new Date("2026-06-11T08:00:00.000Z"),
          title: "Point produit",
        },
      ],
      timezone: "Europe/Paris",
    });

    expect(md).toContain("# Briefing du 2026-06-11");
    expect(md).toContain("Point produit");
    expect(md).toContain("Sortie Next 16");
    expect(md).toContain("**[Important]** Préférer des résumés concis");
    expect(md).toContain("[ ] Terminer 1 quiz (0/1)");
    expect(md.length).toBeLessThanOrEqual(2000);
  });
});
