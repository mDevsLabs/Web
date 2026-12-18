import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildReleaseAssetUrl,
  DESKTOP_APP,
  getDesktopPlatforms,
} from "@/lib/site/downloads-data";
import { maiModelsList } from "@/lib/site/mai-models";
import { modelsData } from "@/lib/site/models-data";
import { getNewsArticles } from "@/lib/site/news";

const ROOT = resolve(import.meta.dirname, "..", "..");

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), "utf8");
}

describe("Mises à jour BlackLine et Site (novembre-décembre 2026)", () => {
  it("conserve des boutons BlackLine contrastés et lisibles (monochrome zinc)", () => {
    const ageGate = readRepoFile("components/blackline/age-gate.tsx");
    const host = readRepoFile("components/blackline/blackline-host.tsx");

    expect(ageGate).toContain("text-white");
    expect(ageGate).toContain("bg-white text-zinc-950");
    expect(ageGate).not.toContain("bg-[#c6dd94]");
    expect(host).toContain("border-white/25 bg-white/5 text-white");
    expect(host).toContain("Annuler");
  });

  it("synchronise le menu déroulant du site sans persistance group-focus-within", () => {
    const desktopNav = readRepoFile(
      "components/site/navbar/desktop-navigation.tsx"
    );

    expect(desktopNav).not.toContain("group-focus-within");
    expect(desktopNav).toContain('isOpen ? "rotate-180" : ""');
  });

  it("simplifie le menu de compte du site en un seul bouton", () => {
    const accountMenu = readRepoFile("components/site/navbar/account-menu.tsx");

    expect(accountMenu).not.toContain("group-focus-within");
    expect(accountMenu).not.toContain("ChevronDown");
    expect(accountMenu).toContain("Connexion");
    expect(accountMenu).toContain("Se déconnecter");
  });

  it("positionne la date de sortie mAI-2.5 sur 12/2026", () => {
    const modelsPage = readRepoFile("app/(chat)/site/models/page.tsx");
    for (const id of ["mai-2.5-opal", "mai-2.5-apex", "mai-2.5-omni"]) {
      const card = modelsData.find((m) => m.id === id);
      const apiModel = maiModelsList.find((m) => m.id === id);
      expect(card?.releaseDate).toBe("12/2026");
      expect(apiModel?.releaseDate).toBe("2026-12");
    }
    expect(modelsPage).not.toContain('releaseDate: "19/11/2026"');
    expect(modelsPage).toContain('releaseDate: "12/2026"');
  });

  it("expose les téléchargements mAI Desktop par plateforme et architecture", () => {
    const platforms = getDesktopPlatforms("1.0.0");

    expect(DESKTOP_APP.image).toBe("/download.png");
    expect(platforms.map((platform) => platform.id)).toEqual([
      "windows",
      "macos",
      "linux",
      "ios",
      "android",
    ]);

    expect(
      platforms
        .find((platform) => platform.id === "windows")
        ?.assets.map((asset) => asset.fileName)
    ).toEqual([
      "mAI-1.0.0-win-x64-setup.exe",
      "mAI-1.0.0-win-x64-portable.exe",
    ]);
    expect(
      platforms
        .find((platform) => platform.id === "macos")
        ?.assets.map((asset) => asset.fileName)
    ).toEqual(["mAI-1.0.0.dmg", "mAI-1.0.0-arm64.dmg"]);
    expect(
      platforms
        .find((platform) => platform.id === "linux")
        ?.assets.map((asset) => asset.fileName)
    ).toEqual([
      "mAI-1.0.0-linux-x86_64.AppImage",
      "mAI-1.0.0-linux-arm64.AppImage",
      "mAI-1.0.0-linux-amd64.deb",
      "mAI-1.0.0-linux-arm64.deb",
      "mAI-1.0.0-linux-x86_64.rpm",
      "mAI-1.0.0-linux-aarch64.rpm",
    ]);
    expect(
      platforms
        .find((platform) => platform.id === "ios")
        ?.assets.map((asset) => asset.fileName)
    ).toEqual(["mAI-unsigned.ipa"]);
    expect(
      platforms
        .find((platform) => platform.id === "android")
        ?.assets.map((asset) => asset.fileName)
    ).toEqual(["mai-mobile-android-debug-app-debug.apk"]);

    expect(buildReleaseAssetUrl("1.0.0", "mAI-1.0.0-win-x64-setup.exe")).toBe(
      "https://github.com/mDevsLabs/Web/releases/download/stable.1.0.0/mAI-1.0.0-win-x64-setup.exe"
    );
  });

  it("publie les deux articles d'annonce sur l'arrêt de l'API et la fin des mises à jour de mAI CLI", () => {
    const articles = getNewsArticles();
    const apiArticle = articles.find(
      (article) => article.slug === "arret-api-mai-decembre-2026"
    );
    const cliArticle = articles.find(
      (article) => article.slug === "fin-mises-a-jour-mai-cli"
    );

    expect(apiArticle).toBeDefined();
    expect(apiArticle?.date).toBe("2026-11-23");
    expect(apiArticle?.visibility).toBe("featured");
    expect(apiArticle?.content).toContain("10 décembre 2026");

    expect(cliArticle).toBeDefined();
    expect(cliArticle?.date).toBe("2026-11-23");
    expect(cliArticle?.visibility).toBe("featured");
    expect(cliArticle?.content).toContain("mAI CLI");

    expect(
      existsSync(
        resolve(ROOT, "components/site/account/quota-resets-section.tsx")
      )
    ).toBe(false);
    expect(existsSync(resolve(ROOT, "app/(chat)/site/actions/resets.ts"))).toBe(
      false
    );
  });
});
