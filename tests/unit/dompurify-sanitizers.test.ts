import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sanitizeCalls } = vi.hoisted(() => ({
  sanitizeCalls: [] as Array<{
    config: Record<string, unknown>;
    dirty: string;
  }>,
}));

// Note : Vitest tourne sous Node (`environment: "node"`) sans `jsdom`.
// Ce mock capture la configuration exacte passée à `DOMPurify.sanitize` et
// reproduit le filtrage des balises/attributs déclarés dans `FORBID_TAGS` /
// `FORBID_ATTR` pour vérifier l'intégration complète des assainisseurs.
vi.mock("dompurify", () => {
  const sanitize = (dirty: string, config: Record<string, unknown> = {}) => {
    sanitizeCalls.push({ config, dirty });
    let out = dirty;
    const forbidTags = Array.isArray(config.FORBID_TAGS)
      ? (config.FORBID_TAGS as string[])
      : [];
    const forbidAttr = Array.isArray(config.FORBID_ATTR)
      ? (config.FORBID_ATTR as string[])
      : [];
    for (const tag of forbidTags) {
      const pairRe = new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi");
      const selfRe = new RegExp(`<${tag}[^>]*\\/?>`, "gi");
      out = out.replace(pairRe, "").replace(selfRe, "");
    }
    for (const attr of forbidAttr) {
      const attrRe = new RegExp(
        `\\s${attr}\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+)`,
        "gi"
      );
      out = out.replace(attrRe, "");
    }
    return out;
  };
  return {
    default: {
      isSupported: true,
      sanitize,
    },
  };
});

import DOMPurify from "dompurify";
import { sanitizeSvg } from "@/components/chat/diagram-card";
import { DIFF_SANITIZE_CONFIG } from "@/components/chat/diffview";
import { EDITOR_HTML_SANITIZE_CONFIG } from "@/lib/editor/functions";

describe("F-34 — sanitizeSvg sans foreignObject et <style> interdit dans les assainisseurs DOMPurify", () => {
  beforeEach(() => {
    sanitizeCalls.length = 0;
  });

  it("sanitizeSvg interdit foreignObject, style et script, et neutralise <foreignObject><body onload=.../>", () => {
    const cleaned = sanitizeSvg(
      '<svg><foreignObject><body onload="alert(1)"/></foreignObject><rect width="10" height="10"/></svg>'
    );

    expect(sanitizeCalls).toHaveLength(1);
    const { config } = sanitizeCalls[0];
    expect(config.FORBID_TAGS).toContain("foreignObject");
    expect(config.FORBID_TAGS).toContain("style");
    expect(Array.isArray(config.ADD_TAGS) ? config.ADD_TAGS : []).not.toContain(
      "foreignObject"
    );
    expect(cleaned.toLowerCase()).not.toContain("<foreignobject");
    expect(cleaned).not.toContain("onload");
    expect(cleaned).toContain('<rect width="10" height="10"/>');
  });

  it("diagram-card configure Mermaid avec htmlLabels: false", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "components/chat/diagram-card.tsx"),
      "utf8"
    );
    expect(src).toContain("htmlLabels: false");
    expect(src).not.toContain('ADD_TAGS: ["foreignObject"]');
  });

  it("functions.tsx et diffview.tsx interdisent explicitement <style> avant ProseMirror", () => {
    expect(EDITOR_HTML_SANITIZE_CONFIG.FORBID_TAGS).toContain("style");
    expect(DIFF_SANITIZE_CONFIG.FORBID_TAGS).toContain("style");

    const dirty = "<style>body{display:none}</style><p>Contenu</p>";
    const cleanEditor = DOMPurify.sanitize(dirty, EDITOR_HTML_SANITIZE_CONFIG);
    const cleanDiff = DOMPurify.sanitize(dirty, DIFF_SANITIZE_CONFIG);

    expect(cleanEditor.toLowerCase()).not.toContain("<style");
    expect(cleanDiff.toLowerCase()).not.toContain("<style");
    expect(cleanEditor).toContain("<p>Contenu</p>");
    expect(cleanDiff).toContain("<p>Contenu</p>");
  });
});
