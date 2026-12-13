import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildDesktopHtmlIcons,
  DESKTOP_HTML_ICON_SPECS,
  loadDesktopIconSvg,
  renderIconsInHtml,
} from "../../apps/desktop/scripts/icons.mjs";

const DESKTOP_DIR = path.resolve(process.cwd(), "apps/desktop");

describe("mAI Desktop — intégration @mdevs/icons", () => {
  it("résout toutes les icônes déclarées via @mdevs/icons sans style light-dark bloquant", () => {
    const resolved = buildDesktopHtmlIcons();
    const keys = Object.keys(DESKTOP_HTML_ICON_SPECS);
    expect(keys.length).toBeGreaterThanOrEqual(16);

    for (const key of keys) {
      const svg = resolved[key];
      expect(svg).toBeDefined();
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).not.toContain("light-dark(");
      expect(svg).not.toContain("--md-icon-color");
      expect(svg).toContain('aria-hidden="true"');
    }
  });

  it("rejette tout marqueur inconnu ou résiduel dans renderIconsInHtml", () => {
    const icons = {
      sample: loadDesktopIconSvg("misc", "info", { size: 15 }),
    };

    const rendered = renderIconsInHtml(
      "<span><!-- @mdevs-icon:sample --></span>",
      icons
    );
    expect(rendered).toContain("<svg ");
    expect(rendered).not.toContain("@mdevs-icon");

    expect(() =>
      renderIconsInHtml("<span><!-- @mdevs-icon:inexistant --></span>", icons)
    ).toThrow(/inconnue/i);
  });

  it("n'embarque plus aucun SVG écrit en dur dans les HTML sources", () => {
    for (const rel of [
      "src/about/index.html",
      "src/terminal/index.html",
      "src/offline/index.html",
    ]) {
      const html = readFileSync(path.join(DESKTOP_DIR, rel), "utf8");
      expect(html).not.toMatch(/<svg[\s>]/i);
      expect(html).toContain("<!-- @mdevs-icon:");
    }
  });

  it("produit des fichiers dist HTML sans marqueurs non résolus après build", () => {
    for (const rel of [
      "dist/about/index.html",
      "dist/terminal/index.html",
      "dist/offline/index.html",
    ]) {
      const target = path.join(DESKTOP_DIR, rel);
      if (!existsSync(target)) continue;
      const builtHtml = readFileSync(target, "utf8");
      expect(builtHtml).toContain("<svg ");
      expect(builtHtml).not.toContain("@mdevs-icon:");
      expect(builtHtml).not.toContain("light-dark(");
    }
  });
});
