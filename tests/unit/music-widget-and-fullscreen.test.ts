import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  clampWidgetPosition,
  computeWidgetBounds,
  defaultWidgetPosition,
  fromPersistedWidgetPosition,
  parsePersistedWidgetPosition,
  snapWidgetNearEdge,
  toPersistedWidgetPosition,
  type ViewportMetrics,
} from "@/lib/music/floating-widget-position";

const ROOT = process.cwd();

const METRICS: ViewportMetrics = {
  height: 800,
  margin: 16,
  widgetHeight: 160,
  widgetWidth: 320,
  width: 1280,
};

describe("Widget flottant mAI Music — géométrie & persistance", () => {
  it("calcule les bornes sûres et contraint toute position hors écran", () => {
    const bounds = computeWidgetBounds(METRICS);
    expect(bounds).toEqual({ maxX: 944, maxY: 624, minX: 16, minY: 16 });

    expect(clampWidgetPosition({ x: -200, y: -50 }, METRICS)).toEqual({
      x: 16,
      y: 16,
    });
    expect(clampWidgetPosition({ x: 4000, y: 2000 }, METRICS)).toEqual({
      x: 944,
      y: 624,
    });
    expect(defaultWidgetPosition(METRICS)).toEqual({ x: 944, y: 624 });
  });

  it("aimante le widget aux bords lorsqu'il est relâché à proximité", () => {
    expect(snapWidgetNearEdge({ x: 30, y: 200 }, METRICS, 28)).toEqual({
      x: 16,
      y: 200,
    });
    expect(snapWidgetNearEdge({ x: 930, y: 610 }, METRICS, 28)).toEqual({
      x: 944,
      y: 624,
    });
    expect(snapWidgetNearEdge({ x: 400, y: 300 }, METRICS, 28)).toEqual({
      x: 400,
      y: 300,
    });
  });

  it("sérialise en ratios normalisés et restaure proprement sur un autre écran", () => {
    const persisted = toPersistedWidgetPosition({ x: 16, y: 320 }, METRICS);
    expect(persisted.anchorX).toBe("left");
    expect(persisted.xRatio).toBe(0);

    const parsed = parsePersistedWidgetPosition(JSON.stringify(persisted));
    expect(parsed).not.toBeNull();
    if (!parsed) return;

    // Restauration sur un écran mobile étroit : reste strictement dans le viewport
    const mobileMetrics: ViewportMetrics = {
      height: 667,
      margin: 16,
      widgetHeight: 160,
      widgetWidth: 320,
      width: 375,
    };
    const restored = fromPersistedWidgetPosition(parsed, mobileMetrics);
    expect(restored.x).toBe(16);
    expect(restored.y).toBeGreaterThanOrEqual(16);
    expect(restored.y).toBeLessThanOrEqual(667 - 160 - 16);
  });

  it("ignore les données localStorage corrompues", () => {
    expect(parsePersistedWidgetPosition(null)).toBeNull();
    expect(parsePersistedWidgetPosition("{invalid")).toBeNull();
    expect(
      parsePersistedWidgetPosition(JSON.stringify({ xRatio: "x" }))
    ).toBeNull();
  });
});

describe("Contrats structurels — lib/content/ et directives Fluid CPU", () => {
  it("déplace le contenu éditorial dans lib/content/site et lib/content/documentation sans laisser content/", () => {
    expect(existsSync(path.join(ROOT, "content"))).toBe(false);
    expect(existsSync(path.join(ROOT, "lib/content/site/news"))).toBe(true);
    expect(existsSync(path.join(ROOT, "lib/content/documentation"))).toBe(true);

    const musicMd = readFileSync(
      path.join(ROOT, "lib/content/site/news/introducing-mai-music/index.md"),
      "utf8"
    );
    // Pas de double affichage immédiat de /music.png dans le corps Markdown
    expect(musicMd).not.toContain(
      "![mAI Music — L'application musicale de la suite mAI](/music.png)"
    );
  });

  it("documente les règles d'économie du Fluid CPU Vercel dans AGENTS.md", () => {
    const agentsMd = readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
    expect(agentsMd).toContain("Fluid CPU");
    expect(agentsMd).toContain("Vercel Fluid Compute");
    expect(agentsMd).toContain("supportsCancellation");
    expect(agentsMd).toContain("lib/content/site/");
    expect(agentsMd).toContain("lib/content/documentation/");
  });
});
