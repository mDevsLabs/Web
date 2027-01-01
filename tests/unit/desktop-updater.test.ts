import { describe, expect, it, vi } from "vitest";
import { selectAssetForCurrentPlatform } from "../../apps/desktop/src/updater";

const asset = (name: string, size: number) => ({
  browser_download_url: `https://example.com/${name}`,
  name,
  size,
});

const assets = [
  asset("latest.yml", 100),
  asset("maicli-desktop-win32-x64.exe", 120_000_000),
  asset("mai-code-desktop-win32-x64.exe", 120_000_000),
  asset("mAI-win-x64-0.9.1.exe", 125_000_000),
  asset("mAI-0.9.1-win-x64-portable.exe", 125_000_000),
  asset("mAI-Coder-0.9.1-x64.exe", 120_000_000),
  asset("maicli-desktop-darwin-arm64.dmg", 110_000_000),
  asset("mai-code-desktop-darwin-arm64.dmg", 110_000_000),
  asset("mAI-0.9.1.dmg", 110_000_000),
  asset("mAI-0.9.1-arm64.dmg", 110_000_000),
  asset("maicli-desktop-linux-x64.AppImage", 115_000_000),
  asset("mai-code-desktop-linux-x64.AppImage", 115_000_000),
  asset("mAI-0.9.1.AppImage", 115_000_000),
  asset("mai-desktop_0.9.1_amd64.deb", 90_000_000),
];

function selectFor(platform: string, arch: string) {
  vi.stubGlobal("process", { ...process, arch, platform });
  try {
    return selectAssetForCurrentPlatform(assets);
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("updater bureau", () => {
  it("sélectionne l'installateur Windows sans confondre avec Coder, mAI Code ou mAICLI", () => {
    expect(selectFor("win32", "x64")?.name).toBe("mAI-win-x64-0.9.1.exe");
  });

  it("ignore le paquet portable Windows", () => {
    vi.stubGlobal("process", { ...process, arch: "x64", platform: "win32" });
    const name = selectAssetForCurrentPlatform([
      asset("mAI-0.9.1-win-x64-portable.exe", 125_000_000),
    ])?.name;
    vi.unstubAllGlobals();
    expect(name).toBeUndefined();
  });

  it("préfère l'installateur nommé setup", () => {
    vi.stubGlobal("process", { ...process, arch: "x64", platform: "win32" });
    const name = selectAssetForCurrentPlatform([
      asset("mAI-win-x64-0.9.1.exe", 125_000_000),
      asset("mAI-0.9.2-win-x64-setup.exe", 126_000_000),
    ])?.name;
    vi.unstubAllGlobals();
    expect(name).toBe("mAI-0.9.2-win-x64-setup.exe");
  });

  it("sélectionne l'asset macOS arm64 approprié", () => {
    expect(selectFor("darwin", "arm64")?.name).toBe("mAI-0.9.1-arm64.dmg");
  });

  it("sélectionne l'asset macOS x64 sans arm64", () => {
    expect(selectFor("darwin", "x64")?.name).toBe("mAI-0.9.1.dmg");
  });

  it("sélectionne AppImage en priorité sous Linux", () => {
    expect(selectFor("linux", "x64")?.name).toBe("mAI-0.9.1.AppImage");
  });

  it("sélectionne l'asset Linux arm64 ou x64 sans les croiser", () => {
    const linuxAssets = [
      asset("maicli-desktop-linux-arm64.AppImage", 115_000_000),
      asset("maicli-desktop-linux-x64.AppImage", 115_000_000),
      asset("mAI-1.0.0-linux-x86_64.AppImage", 115_000_000),
      asset("mAI-1.0.0-linux-arm64.AppImage", 115_000_000),
      asset("mAI-1.0.0-linux-amd64.deb", 90_000_000),
      asset("mAI-1.0.0-linux-arm64.deb", 90_000_000),
      asset("mAI-1.0.0-linux-x86_64.rpm", 92_000_000),
      asset("mAI-1.0.0-linux-aarch64.rpm", 92_000_000),
    ];

    vi.stubGlobal("process", { ...process, arch: "arm64", platform: "linux" });
    try {
      expect(selectAssetForCurrentPlatform(linuxAssets)?.name).toBe(
        "mAI-1.0.0-linux-arm64.AppImage"
      );
      expect(
        selectAssetForCurrentPlatform(
          linuxAssets.filter((a) => !a.name.endsWith(".AppImage"))
        )?.name
      ).toBe("mAI-1.0.0-linux-arm64.deb");
      expect(
        selectAssetForCurrentPlatform(
          linuxAssets.filter((a) => a.name.endsWith(".rpm"))
        )?.name
      ).toBe("mAI-1.0.0-linux-aarch64.rpm");
      expect(
        selectAssetForCurrentPlatform([
          asset("mAI-1.0.0-linux-x86_64.AppImage", 115_000_000),
        ])
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal("process", { ...process, arch: "x64", platform: "linux" });
    try {
      expect(selectAssetForCurrentPlatform(linuxAssets)?.name).toBe(
        "mAI-1.0.0-linux-x86_64.AppImage"
      );
      expect(
        selectAssetForCurrentPlatform([
          asset("mAI-1.0.0-linux-arm64.AppImage", 115_000_000),
        ])
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sélectionne les paquets unifiés mAI-Desktop-* sans numéro de version", () => {
    const unifiedAssets = [
      asset("mAI-Desktop-win-x64-setup.exe", 126_000_000),
      asset("mAI-Desktop-win-x64-portable.exe", 125_000_000),
      asset("mAI-Desktop-mac-x64.dmg", 110_000_000),
      asset("mAI-Desktop-mac-arm64.dmg", 111_000_000),
      asset("mAI-Desktop-linux-x64.AppImage", 115_000_000),
      asset("mAI-Desktop-linux-arm64.AppImage", 116_000_000),
      asset("mAI-Desktop-linux-x64.deb", 90_000_000),
      asset("mAI-Desktop-linux-arm64.deb", 91_000_000),
      asset("mAI-Desktop-linux-x64.rpm", 92_000_000),
      asset("mAI-Desktop-linux-arm64.rpm", 93_000_000),
      asset("mAI-ios.ipa", 45_000_000),
      asset("mAI-android.apk", 48_000_000),
    ];

    const pick = (platform: string, arch: string, list = unifiedAssets) => {
      vi.stubGlobal("process", { ...process, arch, platform });
      try {
        return selectAssetForCurrentPlatform(list)?.name;
      } finally {
        vi.unstubAllGlobals();
      }
    };

    expect(pick("win32", "x64")).toBe("mAI-Desktop-win-x64-setup.exe");
    expect(pick("darwin", "x64")).toBe("mAI-Desktop-mac-x64.dmg");
    expect(pick("darwin", "arm64")).toBe("mAI-Desktop-mac-arm64.dmg");
    expect(pick("linux", "x64")).toBe("mAI-Desktop-linux-x64.AppImage");
    expect(pick("linux", "arm64")).toBe("mAI-Desktop-linux-arm64.AppImage");
    expect(
      pick(
        "linux",
        "arm64",
        unifiedAssets.filter((a) => !a.name.endsWith(".AppImage"))
      )
    ).toBe("mAI-Desktop-linux-arm64.deb");
    expect(
      pick(
        "linux",
        "x64",
        unifiedAssets.filter((a) => a.name.endsWith(".rpm"))
      )
    ).toBe("mAI-Desktop-linux-x64.rpm");
  });
});
