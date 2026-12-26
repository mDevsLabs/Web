import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COMPOSER_TEXT_METRICS_CLASS } from "@/components/chat/input/mention-highlighted-textarea";

describe("Alignement typographique du curseur dans les barres de Chat (tous modes)", () => {
  it("verrouille des métriques identiques sans md:text-sm entre overlay et textarea", () => {
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain("text-[15px]");
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain("md:text-[15px]");
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain("leading-[1.625]");
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain("font-sans");
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain("tracking-normal");
    expect(COMPOSER_TEXT_METRICS_CLASS).toContain(
      "[font-variant-ligatures:none]"
    );
    expect(COMPOSER_TEXT_METRICS_CLASS).not.toContain("md:text-sm");
  });

  it("unifie Chat, Agent/Plan et May sur les mêmes métriques sans PromptInputTextarea", () => {
    const repoRoot = path.resolve(import.meta.dirname, "..", "..");
    const chat = fs.readFileSync(
      path.join(repoRoot, "components/chat/multimodal-input.tsx"),
      "utf8"
    );
    const agent = fs.readFileSync(
      path.join(repoRoot, "components/agent/agent-composer.tsx"),
      "utf8"
    );
    const may = fs.readFileSync(
      path.join(repoRoot, "components/may/may-composer.tsx"),
      "utf8"
    );

    expect(chat).toContain("MentionHighlightedTextarea");
    expect(chat).not.toContain("PromptInputTextarea");
    expect(agent).toContain("MentionHighlightedTextarea");
    expect(may).toContain("text-[15px] md:text-[15px]");
    expect(may).toContain("leading-[1.625]");
  });
});
