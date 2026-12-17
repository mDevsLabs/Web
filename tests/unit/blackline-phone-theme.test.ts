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
    const phoneBundleSrc = [
      appSrc,
      ...[
        "phone-types.tsx",
        "phone-tabs-world.tsx",
        "phone-tabs-combat.tsx",
        "phone-tabs-social.tsx",
      ].map((file) =>
        fs.readFileSync(
          path.join(ROOT, "apps/blackline/src/ui/phone", file),
          "utf8"
        )
      ),
    ].join("\n");
    expect(appSrc).toMatch(/from ['"]@mdevs\/ui\/primitives['"]/);
    expect(appSrc).toContain("<ThemeProvider");
    expect(phoneBundleSrc).toContain("<GlassCard");
    expect(phoneBundleSrc).toContain("<SegmentedControl");
    expect(phoneBundleSrc).toContain("<Switch");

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

  it("isole le thème clair @mdevs/ui et la police Inter dans la feuille différée du téléphone", () => {
    const phoneCssPath = path.join(
      ROOT,
      "components/blackline/blackline-phone.css"
    );
    const criticalCssPath = path.join(
      ROOT,
      "components/blackline/blackline.css"
    );
    expect(fs.existsSync(phoneCssPath)).toBe(true);
    const phoneCss = fs.readFileSync(phoneCssPath, "utf8");
    const criticalCss = fs.readFileSync(criticalCssPath, "utf8");
    expect(criticalCss).not.toContain("@mdevs/ui");
    expect(criticalCss).not.toContain("inter-variable");
    expect(phoneCss).toContain("--md-icon-color:#09090b");
    expect(phoneCss).toContain("color-scheme:light");
    expect(phoneCss).toContain("stroke:#09090b");
    expect(phoneCss).toMatch(
      /url\(["']?\/blackline\/assets\/inter-variable-[^"')]+\.woff2["']?\)/
    );
    expect(phoneCss).toMatch(
      /\.blackline-root \.md-root\[data-md-theme=(["']?)dark\1\]/
    );
  });
});
