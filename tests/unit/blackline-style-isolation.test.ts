import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const FICHIERS_CSS = [
  "components/blackline/blackline.css",
  "components/blackline/blackline-phone.css",
  "components/blackline/blackline-blackworld.css",
];

describe("isolation des feuilles Blackline exécutées", () => {
  const CRITIQUE = path.join(process.cwd(), FICHIERS_CSS[0]);

  it("existe : la feuille est générée par scripts/build-blackline-css.mjs", () => {
    for (const rel of FICHIERS_CSS) {
      expect(fs.existsSync(path.join(process.cwd(), rel)), rel).toBe(true);
    }
  });

  it("ne modifie aucun sélecteur hors de .blackline-root", () => {
    for (const rel of FICHIERS_CSS) {
      const css = postcss.parse(
        fs.readFileSync(path.join(process.cwd(), rel), "utf8")
      );
      const violations: string[] = [];
      css.walkRules((rule) => {
        let parent: typeof rule.parent | postcss.Document = rule.parent;
        while (parent) {
          if (parent.type === "atrule" && parent.name.endsWith("keyframes")) {
            return;
          }
          parent = parent.parent;
        }
        for (const selector of rule.selectors) {
          if (!selector.startsWith(".blackline-root")) {
            violations.push(selector);
          }
        }
      });
      expect(violations, rel).toEqual([]);
    }
  });

  it("préfixe ses animations, pour ne pas heurter l'interface mAI", () => {
    for (const rel of FICHIERS_CSS) {
      const css = postcss.parse(
        fs.readFileSync(path.join(process.cwd(), rel), "utf8")
      );
      css.walkAtRules((rule) => {
        if (rule.name.endsWith("keyframes")) {
          expect(rule.params.startsWith("blackline-"), rel).toBe(true);
        }
      });
    }
  });

  it("porte les classes d'état sur la racine, pas sur un descendant", () => {
    const classesEtat = [
      "left-handed",
      "no-screen-effects",
      "portrait-blocked",
      "reduced-motion",
      "touch-device",
    ];
    for (const rel of FICHIERS_CSS) {
      const css = postcss.parse(
        fs.readFileSync(path.join(process.cwd(), rel), "utf8")
      );
      const malAncres: string[] = [];
      css.walkRules((rule) => {
        for (const selector of rule.selectors) {
          for (const classe of classesEtat) {
            if (selector.includes(`.blackline-root .${classe}`)) {
              malAncres.push(selector);
            }
          }
        }
      });
      expect(malAncres, rel).toEqual([]);
    }
  });

  it("laisse les classes de composant comme descendants", () => {
    const css = postcss.parse(fs.readFileSync(CRITIQUE, "utf8"));
    const malAncres: string[] = [];
    css.walkRules((rule) => {
      for (const selector of rule.selectors) {
        if (
          /\.blackline-root\.(nav-item|hero|sidebar|footer|menu-main)\b/.test(
            selector
          )
        ) {
          malAncres.push(selector);
        }
      }
    });
    expect(malAncres).toEqual([]);
  });

  it("borne le jeu au viewport : plus aucune position fixe", () => {
    for (const rel of FICHIERS_CSS) {
      const css = postcss.parse(
        fs.readFileSync(path.join(process.cwd(), rel), "utf8")
      );
      const fixes: string[] = [];
      css.walkDecls((decl) => {
        if (decl.prop === "position" && decl.value.trim() === "fixed") {
          fixes.push(decl.parent?.toString() ?? decl.toString());
        }
      });
      expect(fixes, rel).toEqual([]);
    }
  });

  it("pointe la police du jeu vers son emplacement public haché", () => {
    const brut = fs.readFileSync(CRITIQUE, "utf8");
    expect(brut).toMatch(/\/blackline\/fonts\/blackline(?:-[a-f0-9]+)?\.woff/);
    expect(brut).not.toMatch(/url\(["']?\/fonts\//);
  });
});
