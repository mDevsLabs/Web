import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildReleaseAssetUrl,
  countMatchingReleaseAssets,
  DEFAULT_DOWNLOAD_CHANNEL,
  formatAssetSizeFr,
  getDesktopPlatforms,
  resolveAssetForRelease,
} from "@/lib/site/downloads-data";
import {
  estCatalogueReleases,
  filtrerCatalogueReleases,
  normaliserCatalogueReleases,
} from "@/lib/site/github-data";

const ROOT = path.resolve(import.meta.dirname, "..", "..");

function findAsset(platformId: string, assetId: string) {
  const platform = getDesktopPlatforms().find((item) => item.id === platformId);
  const asset = platform?.assets.find((item) => item.id === assetId);
  if (!asset) {
    throw new Error(`Asset introuvable : ${platformId}/${assetId}`);
  }
  return asset;
}

describe("Téléchargements — noms unifiés et alignement CI", () => {
  it("utilise les noms unifiés mAI-Desktop-*, mAI-ios.ipa et mAI-android.apk", () => {
    expect(DEFAULT_DOWNLOAD_CHANNEL).toBe("stable");
    expect(findAsset("windows", "win-x64-setup").fileName).toBe(
      "mAI-Desktop-win-x64-setup.exe"
    );
    expect(findAsset("windows", "win-x64-portable").fileName).toBe(
      "mAI-Desktop-win-x64-portable.exe"
    );
    expect(findAsset("macos", "mac-x64-dmg").fileName).toBe(
      "mAI-Desktop-mac-x64.dmg"
    );
    expect(findAsset("macos", "mac-arm64-dmg").fileName).toBe(
      "mAI-Desktop-mac-arm64.dmg"
    );
    expect(findAsset("linux", "linux-x64-appimage").fileName).toBe(
      "mAI-Desktop-linux-x64.AppImage"
    );
    expect(findAsset("linux", "linux-arm64-appimage").fileName).toBe(
      "mAI-Desktop-linux-arm64.AppImage"
    );
    expect(findAsset("linux", "linux-x64-deb").fileName).toBe(
      "mAI-Desktop-linux-x64.deb"
    );
    expect(findAsset("linux", "linux-arm64-deb").fileName).toBe(
      "mAI-Desktop-linux-arm64.deb"
    );
    expect(findAsset("linux", "linux-x64-rpm").fileName).toBe(
      "mAI-Desktop-linux-x64.rpm"
    );
    expect(findAsset("linux", "linux-arm64-rpm").fileName).toBe(
      "mAI-Desktop-linux-arm64.rpm"
    );
    expect(findAsset("ios", "ios-ipa").fileName).toBe("mAI-ios.ipa");
    expect(findAsset("android", "android-apk").fileName).toBe(
      "mAI-android.apk"
    );
  });

  it("aligne apps/desktop/package.json et .github/workflows/build.yml sur la même convention", () => {
    const desktopPkg = JSON.parse(
      readFileSync(path.join(ROOT, "apps/desktop/package.json"), "utf8")
    ) as {
      build: {
        linux: { artifactName: string };
        mac: { artifactName: string };
        portable: { artifactName: string };
        win: { artifactName: string };
      };
    };
    expect(desktopPkg.build.win.artifactName).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: motif littéral electron-builder
      "mAI-Desktop-win-${arch}-setup.${ext}"
    );
    expect(desktopPkg.build.portable.artifactName).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: motif littéral electron-builder
      "mAI-Desktop-win-${arch}-portable.${ext}"
    );
    expect(desktopPkg.build.mac.artifactName).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: motif littéral electron-builder
      "mAI-Desktop-mac-${arch}.${ext}"
    );
    expect(desktopPkg.build.linux.artifactName).toBe(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: motif littéral electron-builder
      "mAI-Desktop-linux-${arch}.${ext}"
    );

    const workflow = readFileSync(
      path.join(ROOT, ".github/workflows/build.yml"),
      "utf8"
    );
    // biome-ignore lint/suspicious/noTemplateCurlyInString: expression littérale GitHub Actions
    expect(workflow).toContain("mAI-Desktop-linux-${{ matrix.arch }}");
    expect(workflow).toContain("mAI-Desktop-mac");
    expect(workflow).toContain("mAI-Desktop-win-x64");
    expect(workflow).toContain("mAI-ios.ipa");
    expect(workflow).toContain("mAI-android.apk");
    expect(workflow).toContain("mAI-android-debug.apk");
    expect(workflow).not.toContain("mAI-unsigned.ipa");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: substitution shell bash littérale
    expect(workflow).toContain('target="${target//-x86_64./-x64.}"');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: substitution shell bash littérale
    expect(workflow).toContain('target="${target//-amd64./-x64.}"');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: substitution shell bash littérale
    expect(workflow).toContain('target="${target//-aarch64./-arm64.}"');
  });

  it("mappe les icônes OS attendues dans DownloadsClient et inverse uniquement les icônes monochromes", () => {
    const client = readFileSync(
      path.join(ROOT, "app/(site)/site/downloads/DownloadsClient.tsx"),
      "utf8"
    );
    expect(client).toContain(
      'android: { invertDark: true, src: "/android.png" }'
    );
    expect(client).toContain('ios: { invertDark: true, src: "/apple.png" }');
    expect(client).toContain('macos: { invertDark: true, src: "/apple.png" }');
    expect(client).toContain('linux: { invertDark: false, src: "/linux.png" }');
    expect(client).toContain(
      'windows: { invertDark: false, src: "/windows.png" }'
    );
  });
});

describe("Téléchargements — catalogue de releases GitHub publiques", () => {
  const rawReleases = [
    {
      assets: [
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/beta.1.1.0-2/mAI-Desktop-linux-arm64.deb",
          name: "mAI-Desktop-linux-arm64.deb",
          size: 92_000_000,
        },
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/beta.1.1.0-2/mAI-ios.ipa",
          name: "mAI-ios.ipa",
          size: 40_000_000,
        },
        {
          browser_download_url: "https://evil.example/payload.exe",
          name: "mAI-Desktop-win-x64-setup.exe",
          size: 120_000_000,
        },
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/beta.1.1.0-2/../escape.exe",
          name: "../escape.exe",
          size: 100,
        },
      ],
      draft: false,
      html_url: "https://github.com/mDevsLabs/Web/releases/tag/beta.1.1.0-2",
      name: "Beta 1.1.0-2",
      prerelease: true,
      published_at: "2026-12-28T10:00:00Z",
      tag_name: "beta.1.1.0-2",
    },
    {
      assets: [
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/stable.1.0.0/mAI-Desktop-win-x64-setup.exe",
          name: "mAI-Desktop-win-x64-setup.exe",
          size: 130_000_000,
        },
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/stable.1.0.0/mAI-android.apk",
          name: "mAI-android.apk",
          size: 50_000_000,
        },
        {
          browser_download_url:
            "https://github.com/mDevsLabs/Web/releases/download/stable.1.0.0/vibe-android-apk-app-debug.apk",
          name: "vibe-android-apk-app-debug.apk",
          size: 45_000_000,
        },
      ],
      draft: false,
      html_url: "https://github.com/mDevsLabs/Web/releases/tag/stable.1.0.0",
      name: "Stable 1.0.0",
      prerelease: false,
      published_at: "2026-12-20T09:00:00Z",
      tag_name: "stable.1.0.0",
    },
    {
      assets: [],
      draft: true,
      html_url: "https://github.com/mDevsLabs/Web/releases/tag/stable.2.0.0",
      name: "Draft",
      prerelease: false,
      published_at: "2026-12-29T00:00:00Z",
      tag_name: "stable.2.0.0",
    },
    {
      assets: [],
      draft: false,
      html_url: "https://github.com/mDevsLabs/Web/releases/tag/pr.1.1.0-4",
      name: "PR 1.1.0-4",
      prerelease: true,
      published_at: "2026-12-29T00:00:00Z",
      tag_name: "pr.1.1.0-4",
    },
  ];

  it("exclut brouillons, builds pr.* et assets non sûrs, et valide le contrat", () => {
    const catalog = normaliserCatalogueReleases(
      rawReleases,
      {
        assets: [],
        draft: false,
        html_url: "https://github.com/mDevsLabs/Web/releases/tag/stable.0.9.0",
        name: "Stable 0.9.0",
        prerelease: false,
        published_at: "2026-12-01T00:00:00Z",
        tag_name: "stable.0.9.0",
      },
      "mDevsLabs/Web"
    );

    expect(estCatalogueReleases(catalog)).toBe(true);
    expect(catalog.releases.map((item) => item.tagName)).toEqual([
      "beta.1.1.0-2",
      "stable.1.0.0",
      "stable.0.9.0",
    ]);

    const beta = catalog.releases[0];
    expect(beta.channel).toBe("beta");
    expect(beta.version).toBe("1.1.0-2");
    expect(beta.assets.map((asset) => asset.name)).toEqual([
      "mAI-Desktop-linux-arm64.deb",
      "mAI-ios.ipa",
    ]);
    expect(countMatchingReleaseAssets(beta)).toBe(2);

    const stable = filtrerCatalogueReleases(catalog, {
      channel: "stable",
      query: "1.0.0",
    });
    expect(stable.releases.map((item) => item.tagName)).toEqual([
      "stable.1.0.0",
    ]);
  });

  it("résout les liens nouveaux, historiques et le repli sans GitHub", () => {
    const catalog = normaliserCatalogueReleases(
      rawReleases,
      null,
      "mDevsLabs/Web"
    );
    const stableRelease = catalog.releases.find(
      (item) => item.tagName === "stable.1.0.0"
    );
    if (!stableRelease) {
      throw new Error("Release stable.1.0.0 introuvable.");
    }

    expect(
      resolveAssetForRelease(
        findAsset("android", "android-apk"),
        stableRelease,
        "1.0.0",
        "stable"
      )
    ).toEqual({
      available: true,
      fileName: "mAI-android.apk",
      size: 50_000_000,
      url: "https://github.com/mDevsLabs/Web/releases/download/stable.1.0.0/mAI-android.apk",
    });

    // Absent de la release sélectionnée → désactivé plutôt que 404.
    expect(
      resolveAssetForRelease(
        findAsset("ios", "ios-ipa"),
        stableRelease,
        "1.0.0",
        "stable"
      )
    ).toEqual({
      available: false,
      fileName: "mAI-ios.ipa",
      size: null,
      url: null,
    });

    // Ancienne release avec noms historiques.
    const legacyCatalog = normaliserCatalogueReleases(
      [
        {
          assets: [
            {
              browser_download_url:
                "https://github.com/mDevsLabs/Web/releases/download/stable.0.9.9/mAI-0.9.9-linux-amd64.deb",
              name: "mAI-0.9.9-linux-amd64.deb",
              size: 88_000_000,
            },
            {
              browser_download_url:
                "https://github.com/mDevsLabs/Web/releases/download/stable.0.9.9/mAI-unsigned.ipa",
              name: "mAI-unsigned.ipa",
              size: 42_000_000,
            },
            {
              browser_download_url:
                "https://github.com/mDevsLabs/Web/releases/download/stable.0.9.9/mai-mobile-android-debug-app-debug.apk",
              name: "mai-mobile-android-debug-app-debug.apk",
              size: 46_000_000,
            },
          ],
          draft: false,
          html_url:
            "https://github.com/mDevsLabs/Web/releases/tag/stable.0.9.9",
          name: "Stable 0.9.9",
          prerelease: false,
          published_at: "2026-11-15T00:00:00Z",
          tag_name: "stable.0.9.9",
        },
      ],
      null,
      "mDevsLabs/Web"
    );
    const legacyRelease = legacyCatalog.releases[0];
    expect(
      resolveAssetForRelease(
        findAsset("linux", "linux-x64-deb"),
        legacyRelease,
        "1.0.0",
        "stable"
      ).fileName
    ).toBe("mAI-0.9.9-linux-amd64.deb");
    expect(
      resolveAssetForRelease(
        findAsset("ios", "ios-ipa"),
        legacyRelease,
        "1.0.0",
        "stable"
      ).fileName
    ).toBe("mAI-unsigned.ipa");
    expect(
      resolveAssetForRelease(
        findAsset("android", "android-apk"),
        legacyRelease,
        "1.0.0",
        "stable"
      ).fileName
    ).toBe("mai-mobile-android-debug-app-debug.apk");

    // Repli si GitHub n'est pas joignable.
    expect(
      resolveAssetForRelease(
        findAsset("linux", "linux-arm64-deb"),
        null,
        "1.0.0",
        "beta"
      )
    ).toEqual({
      available: true,
      fileName: "mAI-Desktop-linux-arm64.deb",
      size: null,
      url: buildReleaseAssetUrl("1.0.0", "mAI-Desktop-linux-arm64.deb", "beta"),
    });

    expect(formatAssetSizeFr(52_428_800)).toBe("50,0 Mo");
    expect(formatAssetSizeFr(null)).toBeNull();
  });
});
