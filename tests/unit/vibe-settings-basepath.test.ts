import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// BUG-U04 : la redirection vers les réglages écrivait `window.location.href =
// "/settings…"`, hors du `basePath` Next. La navigation doit passer par le
// routeur App (`useRouter`/`next/link`), qui préfixe automatiquement.

const source = fs.readFileSync(
  path.join(process.cwd(), "components/vibe/pages/vibe-routes.tsx"),
  "utf8"
);

describe("Navigation Vibe vers les réglages et basePath (BUG-U04)", () => {
  it("déclare le chemin des réglages hors de l'espace /vibe", () => {
    expect(source).toContain(
      'export const VIBE_SETTINGS_PATH = "/settings?tab=applications#vibe"'
    );
  });

  it("utilise le routeur Next et non `window.location`", () => {
    expect(source).not.toContain("window.location");
    expect(source).toContain('from "next/navigation"');
    expect(source).toContain("router.replace(VIBE_SETTINGS_PATH)");
  });

  it("utilise next/link pour le lien visible", () => {
    expect(source).toContain('from "next/link"');
    expect(source).toContain("<Link");
    expect(source).toContain("href={VIBE_SETTINGS_PATH}");
    // Aucune ancre native ne doit écrire le chemin absolu à la main.
    expect(source).not.toMatch(/<a[\s>][\s\S]*?href="\/settings/);
  });
});
