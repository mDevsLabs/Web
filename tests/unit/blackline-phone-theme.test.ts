import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeBlacklineSettings } from "@/lib/blackline/settings";

describe("Téléphone OWL-OS : thème clair, icônes noires et intégration @mdevs/ui", () => {
  const ROOT = process.cwd();

  it("définit le mode clair comme thème par défaut côté serveur et jeu", () => {
    const typesSrc = fs.readFileSync(
      path.join(ROOT, "apps/blackline/src/types.ts"),
      "utf8"
    );
    expect(typesSrc).toContain("phoneTheme:'light'");

    const normSrc = fs.readFileSync(
      path.join(ROOT, "apps/blackline/src/settings-normalize.ts"),
      "utf8"
    );
    expect(normSrc).toContain(
      "phoneTheme:v.phoneTheme==='dark'?'dark':'light'"
    );

    expect(normalizeBlacklineSettings({ phoneTheme: "light" }).phoneTheme).toBe(
      "light"
    );
    expect(normalizeBlacklineSettings({ phoneTheme: "dark" }).phoneTheme).toBe(
      "dark"
    );
  });

  it("utilise @mdevs/ui dans bw-phone-app.tsx et isole le téléphone en chunk paresseux", () => {
    const appSrc = fs.readFileSync(
      path.join(ROOT, "apps/blackline/src/ui/bw-phone-app.tsx"),
      "utf8"
    );
    expect(appSrc).toContain("from '@mdevs/ui/primitives'");
    expect(appSrc).toContain("<ThemeProvider");
    expect(appSrc).toContain("<GlassCard");
    expect(appSrc).toContain("<SegmentedControl");
    expect(appSrc).toContain("<Switch");

    // Le manifeste est un artefact de build (gitignoré) : absent en CI qui
    // lance les tests unitaires avant `pnpm build`. On ne le vérifie que s'il existe.
    const manifestPath = path.join(ROOT, "public/blackline/manifest.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
        entry: string;
        chunks: string[];
      };
      expect(manifest.entry).toBe("/blackline/assets/blackline.js");
      expect(manifest.chunks.some((c) => c.includes("bw-phone-app-"))).toBe(
        true
      );
    }
  });

  it("force le thème clair et des icônes noires (#09090b) dans blackline.css isolé", () => {
    const css = fs.readFileSync(
      path.join(ROOT, "components/blackline/blackline.css"),
      "utf8"
    );
    expect(css).toContain("--md-icon-color:#09090b");
    expect(css).toContain("color-scheme:light");
    expect(css).toContain("stroke:#09090b");
    expect(css).toMatch(
      /url\(["']?\/blackline\/assets\/inter-variable-[^"')]+\.woff2["']?\)/
    );
    expect(css).toMatch(
      /\.blackline-root \.md-root\[data-md-theme=(["']?)dark\1\]/
    );
  });
});
