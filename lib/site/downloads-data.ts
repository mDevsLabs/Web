/**
 * Données de la page Téléchargements.
 *
 * Module sans dépendance React, partagé entre la page /downloads (client)
 * et l'index de recherche côté serveur (app/api/search).
 *
 * La page ne présente que mAI Desktop. Les noms de fichiers suivent ceux
 * publiés par `.github/workflows/build.yml` dans les releases GitHub
 * `mDevsLabs/Web`, taguées `stable.<version>`.
 */

export type DownloadAsset = {
  /** Libellé court affiché dans le menu déroulant. */
  label: string;
  /** Nom exact du fichier joint à la release GitHub. */
  fileName: string;
  /** Précision d'architecture et de format. */
  note: string;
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

const RELEASES_TAG_PREFIX = "stable.";
const RELEASES_BASE_URL = "https://github.com/mDevsLabs/Web/releases/download";

/** Construit l'URL directe d'un asset de release pour la version courante. */
export function buildReleaseAssetUrl(
  version: string,
  fileName: string
): string {
  return `${RELEASES_BASE_URL}/${RELEASES_TAG_PREFIX}${version}/${fileName}`;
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
 * Plateformes et architectures réellement publiées pour mAI Desktop.
 * Android et iOS ne portent pas le numéro de version dans leur nom de
 * fichier : le tag de release, lui, le porte toujours.
 */
export function getDesktopPlatforms(version: string): DesktopPlatform[] {
  return [
    {
      assets: [
        {
          fileName: `mAI-${version}-win-x64-setup.exe`,
          label: "Installateur",
          note: "x64 · .exe",
        },
        {
          fileName: `mAI-${version}-win-x64-portable.exe`,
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
          fileName: `mAI-${version}.dmg`,
          label: "Intel",
          note: "x64 · .dmg",
        },
        {
          fileName: `mAI-${version}-arm64.dmg`,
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
          fileName: `mAI-${version}-linux-x86_64.AppImage`,
          label: "AppImage",
          note: "x64 · .AppImage",
        },
        {
          fileName: `mAI-${version}-linux-arm64.AppImage`,
          label: "AppImage (ARM64)",
          note: "arm64 · .AppImage",
        },
        {
          fileName: `mAI-${version}-linux-amd64.deb`,
          label: "Debian / Ubuntu",
          note: "x64 · .deb",
        },
        {
          fileName: `mAI-${version}-linux-arm64.deb`,
          label: "Debian / Ubuntu (ARM64)",
          note: "arm64 · .deb",
        },
        {
          fileName: `mAI-${version}-linux-x86_64.rpm`,
          label: "Fedora / RPM",
          note: "x64 · .rpm",
        },
        {
          fileName: `mAI-${version}-linux-aarch64.rpm`,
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
          fileName: "mAI-unsigned.ipa",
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
          fileName: "mai-mobile-android-debug-app-debug.apk",
          label: "Application Android",
          note: "Android · .apk",
        },
      ],
      id: "android",
      label: "Android",
    },
  ];
}
