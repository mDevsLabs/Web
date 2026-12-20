import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getMcpTemplateAvailability } from "@/lib/mcp-templates/transport-status";
import { auditDesignColors } from "../../scripts/audit-design-colors.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function oklchToLinearSrgb(l: number, c: number, hDeg: number) {
  const hRad = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.396_337_777_4 * a + 0.215_803_757_3 * b;
  const m_ = l - 0.105_561_345_8 * a - 0.063_854_172_8 * b;
  const s_ = l - 0.089_484_177_5 * a - 1.291_485_548 * b;

  const l3 = l_ ** 3;
  const m3 = m_ ** 3;
  const s3 = s_ ** 3;

  const r = Math.min(
    1,
    Math.max(
      0,
      4.076_741_662_1 * l3 - 3.307_711_591_3 * m3 + 0.230_969_929_2 * s3
    )
  );
  const g = Math.min(
    1,
    Math.max(
      0,
      -1.268_438_004_6 * l3 + 2.609_757_401_1 * m3 - 0.341_319_396_5 * s3
    )
  );
  const bRgb = Math.min(
    1,
    Math.max(
      0,
      -0.004_196_086_3 * l3 - 0.703_418_614_7 * m3 + 1.707_614_701 * s3
    )
  );

  return { b: bRgb, g, r };
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

function contrastRatio(
  fg: { r: number; g: number; b: number },
  bg: { r: number; g: number; b: number }
): number {
  const y1 = relativeLuminance(fg);
  const y2 = relativeLuminance(bg);
  return (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
}

function parseBlockTokens(blockCss: string) {
  const tokens = new Map<string, { r: number; g: number; b: number }>();
  const regex =
    /--([a-z0-9-]+)\s*:\s*oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*\)/g;
  for (const match of blockCss.matchAll(regex)) {
    const [, name, lStr, cStr, hStr] = match;
    tokens.set(
      name,
      oklchToLinearSrgb(Number(lStr), Number(cStr), Number(hStr))
    );
  }
  return tokens;
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (
        ["node_modules", ".next", ".git", "vibe", "site", "blackline"].includes(
          entry.name
        )
      ) {
        continue;
      }
      walkFiles(path.join(dir, entry.name), out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

describe("I-13 — Garde-fou couleurs ad hoc du design system", () => {
  it("interdit les familles de couleurs brutes hors globals.css et whitelist", () => {
    const report = auditDesignColors(REPO_ROOT);
    expect(report.totalViolations).toBe(0);
    expect(report.violations).toEqual([]);
  });

  it("préserve les exceptions légitimes dans la whitelist", () => {
    const report = auditDesignColors(REPO_ROOT);
    const whitelistedFiles = report.whitelisted.map((entry) => entry.file);
    expect(whitelistedFiles).toContain("components/chat/weather.tsx");
    const badgeSrc = readRepoFile(
      "lib/ai/model-selector/recommended-badge.tsx"
    );
    expect(badgeSrc).toContain("border-info/25 bg-info/10 text-info");
    expect(badgeSrc).toContain("bg-zinc-950 text-white");
  });
});

describe("C-11 / I-17 / I-20 — Anneau de focus, contraste WCAG AA et reduced motion", () => {
  const globals = readRepoFile("app/globals.css");

  it("déclare un anneau de focus valide sur var(--focus-ring, var(--ring))", () => {
    expect(globals).not.toContain("hsl(var(--ring))");
    expect(globals).toContain("--focus-ring: var(--ring);");
    expect(globals).toContain(
      "outline: 2px solid var(--focus-ring, var(--ring));"
    );
    expect(globals).toContain('[role="tab"]');
    expect(globals).toContain('[tabindex]:not([tabindex="-1"])');
  });

  it("encadre les animations utilitaires hôtes avec prefers-reduced-motion", () => {
    expect(globals).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(globals).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("garantit un contraste >= 4.5:1 en thèmes clair et sombre", () => {
    const rootMatch = globals.match(/:root\s*\{([\s\S]*?)\n\}/);
    const darkMatch = globals.match(/\.dark\s*\{([\s\S]*?)\n\}/);
    expect(rootMatch).not.toBeNull();
    expect(darkMatch).not.toBeNull();

    const light = parseBlockTokens(rootMatch?.[1] ?? "");
    const dark = parseBlockTokens(darkMatch?.[1] ?? "");

    for (const surfaceName of ["background", "card", "muted"] as const) {
      const lightBg = light.get(surfaceName);
      const darkBg = dark.get(surfaceName);
      expect(lightBg).toBeDefined();
      expect(darkBg).toBeDefined();
      if (!lightBg || !darkBg) continue;

      for (const token of [
        "muted-foreground",
        "warning",
        "success",
        "info",
        "destructive",
      ]) {
        const lToken = light.get(token);
        const dToken = dark.get(token);
        expect(lToken, `light --${token}`).toBeDefined();
        expect(dToken, `dark --${token}`).toBeDefined();
        if (lToken) {
          expect(
            contrastRatio(lToken, lightBg),
            `clair --${token} sur --${surfaceName}`
          ).toBeGreaterThanOrEqual(4.5);
        }
        if (dToken) {
          expect(
            contrastRatio(dToken, darkBg),
            `sombre --${token} sur --${surfaceName}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }

    const lightRing = light.get("ring");
    const lightBg = light.get("background");
    const darkRing = dark.get("ring");
    const darkBg = dark.get("background");
    expect(lightRing && lightBg).toBeDefined();
    expect(darkRing && darkBg).toBeDefined();
    if (lightRing && lightBg) {
      expect(contrastRatio(lightRing, lightBg)).toBeGreaterThanOrEqual(3);
    }
    if (darkRing && darkBg) {
      expect(contrastRatio(darkRing, darkBg)).toBeGreaterThanOrEqual(3);
    }
  });

  it("ne laisse aucun focus:outline-none orphelin dans app/ ni components/", () => {
    const files = [
      ...walkFiles(path.join(REPO_ROOT, "app")),
      ...walkFiles(path.join(REPO_ROOT, "components")),
    ];
    const orphans: string[] = [];

    for (const absPath of files) {
      const content = readFileSync(absPath, "utf8");
      const lines = content.split("\n");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (
          line.includes("focus:outline-none") &&
          !/(focus:ring|focus-visible:ring|focus-visible:outline)/.test(line)
        ) {
          const rel = path.relative(REPO_ROOT, absPath).replaceAll("\\", "/");
          orphans.push(`${rel}:${i + 1}`);
        }
      }
    }

    expect(orphans).toEqual([]);
  });
});

describe("Contrats Lots 5 & 6 — Recherche, MCP, stubs et génération Vibe", () => {
  it("branche useQuickSearch sur /api/recherche tout en gardant /api/search documenté @deprecated", () => {
    const hookSrc = readRepoFile("hooks/use-quick-search.ts");
    const legacyRoute = readRepoFile("app/(chat)/api/search/route.ts");
    const sidebarSrc = readRepoFile("components/chat/app-sidebar.tsx");

    expect(hookSrc).toContain("/api/recherche?q=");
    expect(hookSrc).not.toContain("/api/search?");
    expect(legacyRoute).toContain("@deprecated");
    expect(sidebarSrc).toContain("mAI Search");
    expect(sidebarSrc).toContain("Rechercher dans mon compte");
  });

  it("signale honnêtement le transport et la disponibilité MCP avant installation", () => {
    expect(
      getMcpTemplateAvailability({ activation: "ready", transport: "http" })
    ).toMatchObject({ badgeLabel: "Prêt", supported: true });
    expect(
      getMcpTemplateAvailability({
        activation: "requires_oauth_flow",
        transport: "http",
      })
    ).toMatchObject({ badgeLabel: "OAuth bientôt", supported: false });
    expect(
      getMcpTemplateAvailability({
        activation: "requires_vetted_stdio",
        transport: "stdio",
      })
    ).toMatchObject({ badgeLabel: "stdio désactivé", supported: false });
    expect(
      getMcpTemplateAvailability({
        activation: "ready",
        transport: "websocket",
      })
    ).toMatchObject({
      badgeLabel: "WebSocket non pris en charge",
      supported: false,
    });
  });

  it("ne conserve aucun stub bientôt disponible dans Boutique Quizzly ni PostStatsModal", () => {
    for (const relPath of [
      "components/quizzly/boutique.tsx",
      "components/vibe/feed/PostStatsModal.tsx",
      "apps/vibe/src/components/feed/PostStatsModal.tsx",
    ]) {
      expect(readRepoFile(relPath).toLowerCase()).not.toContain(
        "bientôt disponible"
      );
    }
  });

  it("fournit un squelette à ChatHost et un bandeau de génération dans les pages /vibe", () => {
    const hostSrc = readRepoFile("components/chat/chat-host.tsx");
    expect(hostSrc).toContain("RouteSkeleton");
    expect(hostSrc).not.toContain("loading: () => null");

    const scriptSrc = readRepoFile("scripts/build-vibe-routes.mjs");
    expect(scriptSrc).toContain("Fichier généré automatiquement par");

    const vibeHome = readRepoFile("app/(chat)/vibe/page.tsx");
    expect(vibeHome).toContain("Fichier généré automatiquement par");
  });
});
