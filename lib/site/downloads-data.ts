/**
 * Données de la page Téléchargements.
 *
 * Module sans dépendance React, partagé entre la page /downloads (client)
 * et l'index de recherche côté serveur (app/api/search).
 *
 * La page ne présente que mAI Desktop (et les paquets mobiles mAI). Les noms
 * de fichiers unifiés suivent ceux publiés par `.github/workflows/build.yml`
 * dans les releases GitHub `mDevsLabs/Web` (`stable.<version>` et `beta.<version>-<n>`).
 */

import {
  type GithubReleaseAssetItem,
  type GithubReleaseCatalogItem,
  type GithubReleaseChannel,
  isAllowedGithubDownloadUrl,
} from "./github-data";

export type DownloadChannel = GithubReleaseChannel;

export type DownloadAssetId =
  | "win-x64-setup"
  | "win-x64-portable"
  | "mac-x64-dmg"
  | "mac-arm64-dmg"
  | "linux-x64-appimage"
  | "linux-arm64-appimage"
  | "linux-x64-deb"
  | "linux-arm64-deb"
  | "linux-x64-rpm"
  | "linux-arm64-rpm"
  | "ios-ipa"
  | "android-apk";

export type DownloadAsset = {
  /** Nom exact du fichier canonique joint à la release GitHub. */
  fileName: string;
  /** Identifiant stable utilisé pour relier un paquet aux assets GitHub (récents ou historiques). */
  id: DownloadAssetId;
  /** Libellé court affiché dans le menu déroulant. */
  label: string;
  /** Précision d'architecture et de format. */
  note: string;
};

export type ResolvedDownloadAsset = {
  available: boolean;
  fileName: string;
  size: number | null;
  url: string | null;
};

export type DesktopPlatform = {
  id: "windows" | "macos" | "linux" | "ios" | "android";
  label: string;
  assets: DownloadAsset[];
};

export type DesktopApp = {
  name: string;
  tagline: string;
  description: string;
  image: string;
};

export const RELEASES_REPO = "mDevsLabs/Web";
export const RELEASES_PAGE_URL = `https://github.com/${RELEASES_REPO}/releases`;
export const DEFAULT_DOWNLOAD_CHANNEL: DownloadChannel = "stable";

const RELEASES_BASE_URL = `https://github.com/${RELEASES_REPO}/releases/download`;

/** Construit l'URL directe d'un asset de release pour un tag GitHub précis. */
export function buildReleaseAssetUrlForTag(
  tagName: string,
  fileName: string
): string {
  return `${RELEASES_BASE_URL}/${encodeURIComponent(tagName)}/${encodeURIComponent(fileName)}`;
}

/** Construit l'URL directe d'un asset de release pour la version et le canal demandés. */
export function buildReleaseAssetUrl(
  version: string,
  fileName: string,
  channel: DownloadChannel = DEFAULT_DOWNLOAD_CHANNEL
): string {
  const tagPrefix = channel === "beta" ? "beta." : "stable.";
  return buildReleaseAssetUrlForTag(`${tagPrefix}${version}`, fileName);
}

/** Formate une taille d'asset en unités lisibles (Ko, Mo, Go). */
export function formatAssetSizeFr(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const units = ["o", "Ko", "Mo", "Go"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded =
    value >= 100 || unitIndex === 0 ? Math.round(value) : value.toFixed(1);
  return `${String(rounded).replace(".", ",")} ${units[unitIndex]}`;
}

export type CliInstallCommand = {
  command: string;
  id: string;
  label: string;
  note: string;
};

export type CliInstallMethod = {
  commands: CliInstallCommand[];
  id: "curl" | "npm";
  label: string;
};

/** Méthodes d'installation du CLI officiel mAI (`mai`). */
export const CLI_INSTALL_METHODS: CliInstallMethod[] = [
  {
    commands: [
      {
        command: "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash",
        id: "curl-cli",
        label: "CLI Terminal (`mai`)",
        note: "Installe le binaire dans ~/.mai/bin",
      },
      {
        command:
          "curl -fsSL https://mai-officiel.vercel.app/install.sh | bash -s -- --desktop",
        id: "curl-desktop",
        label: "Bureau + CLI",
        note: "Installe l'application Bureau et le CLI",
      },
    ],
    id: "curl",
    label: "cURL",
  },
  {
    commands: [
      {
        command: "npm install -g @mdevs/cli",
        id: "npm-global",
        label: "Installation globale (npm)",
        note: "Linux x64/arm64, macOS, Windows x64",
      },
      {
        command: "npx @mdevs/cli --version",
        id: "npx-run",
        label: "Exécution ponctuelle (npx)",
        note: "Sans installation globale",
      },
    ],
    id: "npm",
    label: "npm",
  },
];

export const DESKTOP_APP: DesktopApp = {
  description:
    "Utilisez mAI sur votre ordinateur et vos appareils mobiles avec multi-fenêtres et synchronisation complète de vos conversations.",
  image: "/download.png",
  name: "mAI Desktop",
  tagline:
    "L'application dédiée pour votre poste de travail et vos appareils mobiles.",
};

/**
 * Plateformes et architectures publiées pour mAI Desktop et mAI Mobile.
 * Tous les noms suivent la convention unifiée sans numéro de version
 * (le tag de release porte déjà le canal et la version).
 */
export function getDesktopPlatforms(): DesktopPlatform[] {
  return [
    {
      assets: [
        {
          fileName: "mAI-Desktop-win-x64-setup.exe",
          id: "win-x64-setup",
          label: "Installateur",
          note: "x64 · .exe",
        },
        {
          fileName: "mAI-Desktop-win-x64-portable.exe",
          id: "win-x64-portable",
          label: "Portable",
          note: "x64 · .exe",
        },
      ],
      id: "windows",
      label: "Windows",
    },
    {
      assets: [
        {
          fileName: "mAI-Desktop-mac-x64.dmg",
          id: "mac-x64-dmg",
          label: "Intel",
          note: "x64 · .dmg",
        },
        {
          fileName: "mAI-Desktop-mac-arm64.dmg",
          id: "mac-arm64-dmg",
          label: "Apple Silicon",
          note: "arm64 · .dmg",
        },
      ],
      id: "macos",
      label: "macOS",
    },
    {
      assets: [
        {
          fileName: "mAI-Desktop-linux-x64.AppImage",
          id: "linux-x64-appimage",
          label: "AppImage",
          note: "x64 · .AppImage",
        },
        {
          fileName: "mAI-Desktop-linux-arm64.AppImage",
          id: "linux-arm64-appimage",
          label: "AppImage (ARM64)",
          note: "arm64 · .AppImage",
        },
        {
          fileName: "mAI-Desktop-linux-x64.deb",
          id: "linux-x64-deb",
          label: "Debian / Ubuntu",
          note: "x64 · .deb",
        },
        {
          fileName: "mAI-Desktop-linux-arm64.deb",
          id: "linux-arm64-deb",
          label: "Debian / Ubuntu (ARM64)",
          note: "arm64 · .deb",
        },
        {
          fileName: "mAI-Desktop-linux-x64.rpm",
          id: "linux-x64-rpm",
          label: "Fedora / RPM",
          note: "x64 · .rpm",
        },
        {
          fileName: "mAI-Desktop-linux-arm64.rpm",
          id: "linux-arm64-rpm",
          label: "Fedora / RPM (ARM64)",
          note: "arm64 · .rpm",
        },
      ],
      id: "linux",
      label: "Linux",
    },
    {
      assets: [
        {
          fileName: "mAI-ios.ipa",
          id: "ios-ipa",
          label: "Application iOS",
          note: "iOS · .ipa",
        },
      ],
      id: "ios",
      label: "iOS",
    },
    {
      assets: [
        {
          fileName: "mAI-android.apk",
          id: "android-apk",
          label: "Application Android",
          note: "Android · .apk",
        },
      ],
      id: "android",
      label: "Android",
    },
  ];
}

function isExcludedOtherAppAsset(lowerName: string): boolean {
  return (
    lowerName.includes("vibe") ||
    lowerName.includes("coder") ||
    lowerName.includes("mai-code") ||
    lowerName.includes("maicli") ||
    lowerName.endsWith(".blockmap") ||
    lowerName.endsWith(".yml")
  );
}

function isArm64Name(lowerName: string): boolean {
  return lowerName.includes("arm64") || lowerName.includes("aarch64");
}

function isX64Name(lowerName: string): boolean {
  return (
    lowerName.includes("x86_64") ||
    lowerName.includes("amd64") ||
    lowerName.includes("x64")
  );
}

function findLegacyAsset(
  assetId: DownloadAssetId,
  candidates: GithubReleaseAssetItem[]
): GithubReleaseAssetItem | null {
  const usable = candidates.filter(
    (item) =>
      !isExcludedOtherAppAsset(item.name.toLowerCase()) &&
      isAllowedGithubDownloadUrl(item.url)
  );

  switch (assetId) {
    case "win-x64-setup": {
      const exes = usable.filter((item) => {
        const lower = item.name.toLowerCase();
        return (
          lower.endsWith(".exe") &&
          !lower.includes("portable") &&
          !lower.includes("debug") &&
          !lower.includes("uninstall")
        );
      });
      return (
        exes.find((item) => item.name.toLowerCase().includes("setup")) ??
        exes.find((item) => item.name.toLowerCase().includes("win")) ??
        exes[0] ??
        null
      );
    }
    case "win-x64-portable":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".exe") && lower.includes("portable");
        }) ?? null
      );
    case "mac-x64-dmg":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".dmg") && !isArm64Name(lower);
        }) ?? null
      );
    case "mac-arm64-dmg":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".dmg") && isArm64Name(lower);
        }) ?? null
      );
    case "linux-x64-appimage":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return (
            lower.endsWith(".appimage") &&
            !isArm64Name(lower) &&
            isX64Name(lower)
          );
        }) ??
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".appimage") && !isArm64Name(lower);
        }) ??
        null
      );
    case "linux-arm64-appimage":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".appimage") && isArm64Name(lower);
        }) ?? null
      );
    case "linux-x64-deb":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return (
            lower.endsWith(".deb") && !isArm64Name(lower) && isX64Name(lower)
          );
        }) ??
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".deb") && !isArm64Name(lower);
        }) ??
        null
      );
    case "linux-arm64-deb":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".deb") && isArm64Name(lower);
        }) ?? null
      );
    case "linux-x64-rpm":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return (
            lower.endsWith(".rpm") && !isArm64Name(lower) && isX64Name(lower)
          );
        }) ??
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".rpm") && !isArm64Name(lower);
        }) ??
        null
      );
    case "linux-arm64-rpm":
      return (
        usable.find((item) => {
          const lower = item.name.toLowerCase();
          return lower.endsWith(".rpm") && isArm64Name(lower);
        }) ?? null
      );
    case "ios-ipa":
      return (
        usable.find((item) => item.name.toLowerCase().endsWith(".ipa")) ?? null
      );
    case "android-apk": {
      const apks = usable.filter((item) =>
        item.name.toLowerCase().endsWith(".apk")
      );
      return (
        apks.find((item) => !item.name.toLowerCase().includes("debug")) ??
        apks[0] ??
        null
      );
    }
  }
}

/**
 * Résout l'URL réelle d'un paquet à partir d'une release GitHub sélectionnée.
 *
 * Privilégie le nom unifié (`mAI-Desktop-*`, `mAI-ios.ipa`, `mAI-android.apk`),
 * puis retombe sur les noms historiques pour les anciennes releases. Si aucune
 * release GitHub n'a pu être chargée, fournit le lien canonique de repli.
 */
export function resolveAssetForRelease(
  asset: DownloadAsset,
  release: GithubReleaseCatalogItem | null,
  fallbackVersion: string,
  fallbackChannel: DownloadChannel = DEFAULT_DOWNLOAD_CHANNEL
): ResolvedDownloadAsset {
  if (!release) {
    return {
      available: true,
      fileName: asset.fileName,
      size: null,
      url: buildReleaseAssetUrl(
        fallbackVersion,
        asset.fileName,
        fallbackChannel
      ),
    };
  }

  const targetLower = asset.fileName.toLowerCase();
  const exact = release.assets.find(
    (item) =>
      item.name.toLowerCase() === targetLower &&
      isAllowedGithubDownloadUrl(item.url)
  );
  const matched = exact ?? findLegacyAsset(asset.id, release.assets);

  if (!matched) {
    return {
      available: false,
      fileName: asset.fileName,
      size: null,
      url: null,
    };
  }

  return {
    available: true,
    fileName: matched.name,
    size: matched.size,
    url: matched.url,
  };
}

/** Compte les paquets mAI réellement téléchargeables présents dans une release. */
export function countMatchingReleaseAssets(
  release: GithubReleaseCatalogItem
): number {
  let count = 0;
  for (const platform of getDesktopPlatforms()) {
    for (const asset of platform.assets) {
      if (
        resolveAssetForRelease(asset, release, "", release.channel).available
      ) {
        count += 1;
      }
    }
  }
  return count;
}
