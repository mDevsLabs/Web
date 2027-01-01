// Vérification de mise à jour et téléchargement d'installeurs.
//
// DEUX CONTRATS, DEUX ISSUES
//
// - Issue #13 : les tags publiés suivent `scripts/release-version.mjs`
//   (`stable.x.y.z`, `beta.x.y.z-n`, `pr.x.y.z-n`). Une simple différence de
//   chaîne n'est PAS une mise à jour : le canal demandé est filtré, la
//   meilleure release compatible est choisie explicitement (tri semver
//   décroissant), et un téléchargement n'est proposé que si la candidate est
//   strictement plus récente que la version installée — jamais un downgrade,
//   jamais le même numéro sous un autre préfixe.
//
// - Issue #28 : l'installeur n'est ouvert qu'après contrôle. Le Main choisit
//   lui-même l'asset ; le renderer ne transmet qu'un identifiant opaque.
//   L'URL doit être HTTPS et allowlistée, le nom de fichier un basename
//   strict, et la taille comme le SHA-256 doivent correspondre au manifeste
//   `installer-manifest.json` publié avec la release. Sans manifeste
//   exploitable, rien n'est proposé ni ouvert (fail closed).
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { app, shell } from "electron";

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GithubRelease {
  tag_name: string;
  name: string;
  body: string;
  prerelease: boolean;
  published_at: string;
  assets: ReleaseAsset[];
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  fileName?: string;
  fileSize?: number;
  /** Identifiant opaque du téléchargement, jamais l'URL (issue #28). */
  updateId?: string;
  error?: string;
}

const GITHUB_RELEASES_API = "https://api.github.com/repos/mDevsLabs/Web/releases";

// ─────────────────────────────────────────────────────────────────────────────
// Parsing et comparaison de versions (issue #13)
// ─────────────────────────────────────────────────────────────────────────────

export type ReleaseChannel = "stable" | "beta" | "pr";

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  /** Compteur de build du canal (`beta.x.y.z-N`), absent pour une release finale. */
  build: number | null;
}

export interface ParsedTag {
  channel: ReleaseChannel;
  version: ParsedVersion;
}

const TAG_RE = /^(stable|beta|pr)\.(\d+)\.(\d+)\.(\d+)(?:-(\d+))?$/;
const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Analyse un numéro de version nu (`0.9.3`, `v0.9.3`, `0.9.3-2`). */
export function parseVersionString(raw: string): ParsedVersion | null {
  const match = VERSION_RE.exec(String(raw ?? "").trim());
  if (!match) return null;
  const suffix = match[4];
  return {
    build: suffix && /^\d+$/.test(suffix) ? Number(suffix) : null,
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * Analyse un tag de release (`stable.x.y.z`, `beta.x.y.z-n`, `pr.x.y.z-n`).
 *
 * Un tag ancien sans préfixe de canal est traité comme stable : les releases
 * historiques du dépôt n'en portaient pas.
 */
export function parseReleaseTag(raw: string): ParsedTag | null {
  const tag = String(raw ?? "").trim();
  const match = TAG_RE.exec(tag);
  if (match) {
    const channel = match[1];
    if (channel !== "stable" && channel !== "beta" && channel !== "pr") {
      return null;
    }
    return {
      channel,
      version: {
        build: match[5] ? Number(match[5]) : null,
        major: Number(match[2]),
        minor: Number(match[3]),
        patch: Number(match[4]),
      },
    };
  }
  const version = parseVersionString(tag);
  return version ? { channel: "stable", version } : null;
}

/**
 * Comparaison semver stricte.
 *
 * Même numéro de base : une release finale (sans suffixe) est plus récente
 * que n'importe quel build `x.y.z-n` de ce numéro, et deux builds se
 * comparent par leur compteur. Un candidat à numéro de base égal n'est donc
 * jamais « plus récent » qu'une installation finale du même numéro : le même
 * numéro sous un autre préfixe n'est pas une mise à jour.
 */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.build === null && b.build === null) return 0;
  if (a.build === null) return 1;
  if (b.build === null) return -1;
  if (a.build === b.build) return 0;
  return a.build < b.build ? -1 : 1;
}

/**
 * Canaux éligibles pour un canal demandé : son canal, puis les canaux plus
 * stables. Une installation bêta voit donc aussi les releases stables plus
 * récentes ; une installation stable ne voit jamais une préversion.
 */
export function eligibleChannels(channel: ReleaseChannel): ReleaseChannel[] {
  if (channel === "pr") return ["pr", "beta", "stable"];
  if (channel === "beta") return ["beta", "stable"];
  return ["stable"];
}

/** Canal demandé par l'installation (env `MAI_DESKTOP_CHANNEL`, puis heuristique de version). */
export function resolveRequestedChannel(
  env: string | undefined,
  version: string
): ReleaseChannel {
  const channel = (env ?? "").toLowerCase().trim();
  if (channel === "pr") return "pr";
  if (channel === "beta") return "beta";
  if (channel === "stable") return "stable";
  // BUG-63 : détection par segment de préversion exact (1.0.0-preview n'est
  // pas un canal `pr`, seul `-pr.` / `-pr1` / `-pr` correspond).
  const dashIdx = version.indexOf("-");
  const prerelease = dashIdx >= 0 ? version.slice(dashIdx + 1).toLowerCase() : "";
  const segments = prerelease.split(/[.-]/).filter(Boolean);
  if (segments.some((seg) => /^pr\d*$/.test(seg))) return "pr";
  if (segments.some((seg) => /^beta\d*$/.test(seg))) return "beta";
  return "stable";
}

// Exclure les anciens installateurs Coder et les paquets dédiés mAICLI
// publiés sur la même release GitHub.
function isOtherAppInstaller(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes("coder") || lower.includes("mai-code") || lower.includes("maicli");
}

export function selectAssetForCurrentPlatform(
  assets: ReleaseAsset[]
): ReleaseAsset | null {
  const platform = process.platform;
  const arch = process.arch;

  if (platform === "win32") {
    // Windows : uniquement l'installateur. Un paquet « portable » s'extrait dans
    // %TEMP% à chaque lancement : il ne remplace jamais l'installation et peut
    // démarrer sur une extraction incomplète (modules natifs absents).
    const winExe = assets.filter(
      (a) =>
        a.name.endsWith(".exe") &&
        !isOtherAppInstaller(a.name) &&
        !a.name.toLowerCase().includes("debug") &&
        !a.name.toLowerCase().includes("portable") &&
        !a.name.toLowerCase().includes("uninstall")
    );
    // Priorité à l'installateur nommé « setup », puis à l'ancien nom
    // `mAI-win-<arch>-<version>.exe` des releases déjà publiées.
    const preferred =
      winExe.find((a) => a.name.toLowerCase().includes("setup")) ||
      winExe.find((a) => a.name.toLowerCase().includes("win")) ||
      winExe[0];
    return preferred ?? null;
  }

  if (platform === "darwin") {
    // macOS : .dmg (ou .zip)
    const dmgs = assets.filter(
      (a) => a.name.endsWith(".dmg") && !isOtherAppInstaller(a.name)
    );
    if (arch === "arm64") {
      const armDmg = dmgs.find((a) => a.name.toLowerCase().includes("arm64"));
      if (armDmg) return armDmg;
    } else {
      const x64Dmg = dmgs.find((a) => !a.name.toLowerCase().includes("arm64"));
      if (x64Dmg) return x64Dmg;
    }
    if (dmgs.length > 0) return dmgs[0];

    const zips = assets.filter(
      (a) =>
        a.name.endsWith(".zip") &&
        a.name.toLowerCase().includes("mac") &&
        !isOtherAppInstaller(a.name)
    );
    return zips[0] ?? null;
  }

  if (platform === "linux") {
    const isArmAsset = (name: string) => {
      const lower = name.toLowerCase();
      return lower.includes("arm64") || lower.includes("aarch64");
    };
    const isX64Asset = (name: string) => {
      const lower = name.toLowerCase();
      return (
        lower.includes("x86_64") ||
        lower.includes("amd64") ||
        lower.includes("x64")
      );
    };
    const filterByArch = (list: ReleaseAsset[]) => {
      const exact = list.filter((a) =>
        arch === "arm64"
          ? isArmAsset(a.name)
          : isX64Asset(a.name)
      );
      if (exact.length > 0) return exact;
      // Repli sur un asset sans architecture explicite (anciennes releases)
      // sans jamais croiser x64 et arm64.
      return list.filter(
        (a) => !isArmAsset(a.name) && !isX64Asset(a.name)
      );
    };

    // Linux : AppImage en priorité, sinon deb ou rpm
    const appImages = filterByArch(
      assets.filter(
        (a) => a.name.endsWith(".AppImage") && !isOtherAppInstaller(a.name)
      )
    );
    if (appImages.length > 0) return appImages[0];

    const debs = filterByArch(
      assets.filter(
        (a) => a.name.endsWith(".deb") && !isOtherAppInstaller(a.name)
      )
    );
    if (debs.length > 0) return debs[0];

    const rpms = filterByArch(
      assets.filter(
        (a) => a.name.endsWith(".rpm") && !isOtherAppInstaller(a.name)
      )
    );
    return rpms[0] ?? null;
  }

  return null;
}

export interface CandidateSelection {
  /** Meilleur asset compatible de la meilleure release éligible. */
  asset: ReleaseAsset | null;
  /** Vrai si cette release est strictement plus récente que la version installée. */
  hasUpdate: boolean;
  /** Meilleure release éligible, même si elle n'est pas une mise à jour. */
  release: GithubRelease | null;
  /** Au moins une release éligible avec asset compatible a été trouvée. */
  sawEligible: boolean;
}

/**
 * Choix explicite de la mise à jour (issue #13) : canal filtré, meilleure
 * release compatible en premier, et « mise à jour » uniquement si la
 * candidate est strictement plus récente que la version installée.
 */
export function selectUpdateCandidate(
  releases: readonly GithubRelease[],
  options: { channel: ReleaseChannel; currentVersion: string }
): CandidateSelection {
  const current = parseVersionString(options.currentVersion);
  const allowed = eligibleChannels(options.channel);
  let best: {
    asset: ReleaseAsset;
    release: GithubRelease;
    tag: ParsedTag;
  } | null = null;
  let sawEligible = false;

  for (const release of releases) {
    const tag = parseReleaseTag(release.tag_name ?? "");
    if (!tag || !allowed.includes(tag.channel)) continue;
    const asset = selectAssetForCurrentPlatform(release.assets || []);
    if (!asset) continue;
    sawEligible = true;
    if (!best || compareVersions(tag.version, best.tag.version) > 0) {
      best = { asset, release, tag };
    }
  }

  if (!best) {
    return { asset: null, hasUpdate: false, release: null, sawEligible };
  }
  return {
    asset: best.asset,
    hasUpdate: current !== null && compareVersions(best.tag.version, current) > 0,
    release: best.release,
    sawEligible,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Vérification d'intégrité des installeurs (issue #28)
// ─────────────────────────────────────────────────────────────────────────────

/** Nom du manifeste d'intégrité publié avec chaque release. */
export const INSTALLER_MANIFEST_NAME = "installer-manifest.json";
/** Signature détachée Ed25519 du manifeste (C-09). */
export const INSTALLER_MANIFEST_SIG_NAME = "installer-manifest.json.sig";

/**
 * Clé publique Ed25519 épinglée dans le code (SEC-20 / SEC-21 / Q3).
 *
 * IMPORTANT : ne jamais lire cette clé depuis une variable d'environnement.
 * Mathias doit générer la paire Ed25519 hors dépôt, conserver la clé privée
 * dans le secret CI `MAI_MANIFEST_PRIVATE_KEY_PEM` et coller la clé publique
 * SPKI PEM ci-dessous. Tant qu'elle reste vide, la vérification échoue fermée.
 */
export const PINNED_MANIFEST_PUBLIC_KEY_PEM = "";

/**
 * Clé publique Ed25519 épinglée (format PEM SPKI) obligatoire pour vérifier la
 * signature détachée de `installer-manifest.json` (SEC-20 / SEC-21).
 * Rejette toute clé absente, malformée ou d'un algorithme autre qu'Ed25519.
 */
export function resolvePinnedManifestPublicKey(): string | null {
  const raw = PINNED_MANIFEST_PUBLIC_KEY_PEM.trim();
  if (!raw || !raw.includes("BEGIN PUBLIC KEY")) return null;
  try {
    const keyObject = crypto.createPublicKey({
      format: "pem",
      key: raw,
      type: "spki",
    });
    if (keyObject.asymmetricKeyType !== "ed25519") return null;
    return raw;
  } catch {
    return null;
  }
}

const ED25519_SIGNATURE_B64_RE = /^[A-Za-z0-9+/]{86}==$/;

export function verifyInstallerManifestSignature(
  manifestText: string,
  signatureBase64: string,
  publicKeyPem: string
): boolean {
  try {
    const normalizedSig = signatureBase64.replace(/\s+/g, "");
    if (!ED25519_SIGNATURE_B64_RE.test(normalizedSig)) return false;
    const signature = Buffer.from(normalizedSig, "base64");
    if (signature.length !== 64) return false;
    const keyObject = crypto.createPublicKey({
      format: "pem",
      key: publicKeyPem.trim(),
      type: "spki",
    });
    if (keyObject.asymmetricKeyType !== "ed25519") return false;
    return crypto.verify(
      null,
      Buffer.from(manifestText, "utf8"),
      keyObject,
      signature
    );
  } catch {
    return false;
  }
}

/**
 * Hôtes autorisés pour un téléchargement d'installateur : les releases GitHub
 * et le CDN qui sert leurs assets après redirection. Tout le reste est refusé.
 */
const ALLOWED_INSTALLER_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
] as const;

export function isAllowedInstallerUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_INSTALLER_HOSTS.some((allowed) => allowed === host);
}

/** Basename strict : pas de séparateur, pas de chemin relatif, pas d'octet nul. */
export function isSafeFileName(name: string): boolean {
  const value = String(name ?? "");
  if (value.length === 0 || value.length > 255) return false;
  if (value.includes("/") || value.includes("\\") || value.includes("\0")) {
    return false;
  }
  if (value === "." || value === "..") return false;
  return value === path.basename(value);
}

export interface InstallerManifestEntry {
  name: string;
  sha256: string;
  size: number;
}

/**
 * Analyse `installer-manifest.json` : `{ "files": [{ name, size, sha256 }] }`.
 * Toute entrée invalide est ignorée : une entrée douteuse ne doit jamais
 * valider un binaire.
 */
export function parseInstallerManifest(
  text: string
): Map<string, InstallerManifestEntry> {
  const entries = new Map<string, InstallerManifestEntry>();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return entries;
  }
  const files =
    parsed && typeof parsed === "object"
      ? (parsed as { files?: unknown }).files
      : undefined;
  if (!Array.isArray(files)) return entries;
  for (const raw of files) {
    if (!raw || typeof raw !== "object") continue;
    const { name, sha256, size } = raw as {
      name?: unknown;
      sha256?: unknown;
      size?: unknown;
    };
    if (typeof name !== "string" || !isSafeFileName(name)) continue;
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(sha256)) continue;
    if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) {
      continue;
    }
    entries.set(name, { name, sha256, size });
  }
  return entries;
}

/** Cible de téléchargement vérifiable, fabriquée par le Main seul. */
export interface PendingUpdate {
  fileName: string;
  sha256: string;
  size: number;
  url: string;
}

const pendingUpdates = new Map<string, PendingUpdate>();
let managedInstallerPath: string | null = null;
const CHECK_FETCH_TIMEOUT_MS = 15_000;
const DOWNLOAD_INACTIVITY_TIMEOUT_MS = 30_000;
let checkInFlightPromise: Promise<UpdateCheckResult> | null = null;
let downloadInFlight = false;
let activeDownloadController: AbortController | null = null;

/**
 * Permet d'annuler le téléchargement en cours depuis le Main / À propos (BUG-35).
 */
export function cancelActiveUpdateDownload(): void {
  activeDownloadController?.abort();
  activeDownloadController = null;
}

/**
 * Enregistre la mise à jour à télécharger et renvoie un identifiant opaque :
 * conserve l'identifiant existant si la cible est identique afin qu'un poll de
 * fond n'invalide pas le bouton « Installer » ouvert dans À propos (BUG-35).
 */
export function registerPendingUpdate(pending: PendingUpdate): string {
  for (const [existingId, existing] of pendingUpdates.entries()) {
    if (
      existing.url === pending.url &&
      existing.sha256 === pending.sha256 &&
      existing.size === pending.size &&
      existing.fileName === pending.fileName
    ) {
      return existingId;
    }
  }
  pendingUpdates.clear();
  const updateId = crypto.randomUUID();
  pendingUpdates.set(updateId, pending);
  return updateId;
}

export function getPendingUpdate(updateId: string): PendingUpdate | null {
  if (typeof updateId !== "string") return null;
  return pendingUpdates.get(updateId) ?? null;
}

/**
 * Vrai si le chemin est bien l'installeur téléchargé et vérifié par le Main :
 * la fenêtre À propos ne peut ouvrir que ce fichier.
 */
export function isManagedInstallerPath(filePath: string): boolean {
  return managedInstallerPath !== null && filePath === managedInstallerPath;
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  // BUG-35 : garde d'in-flight pour mutualiser les vérifications concurrentes.
  if (checkInFlightPromise) {
    return checkInFlightPromise;
  }
  checkInFlightPromise = runCheckForUpdates().finally(() => {
    checkInFlightPromise = null;
  });
  return checkInFlightPromise;
}

async function runCheckForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const channel = resolveRequestedChannel(
    process.env.MAI_DESKTOP_CHANNEL,
    currentVersion
  );

  try {
    const response = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "mAI-Desktop",
      },
      signal: AbortSignal.timeout(CHECK_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      return {
        hasUpdate: false,
        currentVersion,
        error: `Erreur GitHub API (${response.status} ${response.statusText}).`,
      };
    }

    const releases = (await response.json()) as GithubRelease[];
    if (!Array.isArray(releases) || releases.length === 0) {
      return {
        hasUpdate: false,
        currentVersion,
        error: "Aucune version publiée trouvée sur le dépôt GitHub.",
      };
    }

    const selection = selectUpdateCandidate(releases, {
      channel,
      currentVersion,
    });

    if (!selection.release || !selection.asset) {
      return {
        hasUpdate: false,
        currentVersion,
        error: selection.sawEligible
          ? undefined
          : `Aucun paquet compatible pour votre système (${process.platform}-${process.arch}) n'a été trouvé.`,
      };
    }

    const { asset, release } = selection;

    if (!selection.hasUpdate) {
      // Pas de downgrade, pas du même numéro sous un autre préfixe.
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: release.tag_name,
      };
    }

    // Fail closed : sans manifeste d'intégrité exploitable, aucune mise à jour
    // n'est proposée — un binaire non authentifié n'est jamais ouvert.
    const manifestAsset = (release.assets || []).find(
      (a) => a.name === INSTALLER_MANIFEST_NAME
    );
    if (
      !manifestAsset ||
      !isAllowedInstallerUrl(manifestAsset.browser_download_url)
    ) {
      return {
        hasUpdate: false,
        currentVersion,
        error: "Release non vérifiable : manifeste d'intégrité absent.",
      };
    }

    let manifestText: string;
    let manifest: Map<string, InstallerManifestEntry>;
    try {
      const manifestResponse = await fetch(manifestAsset.browser_download_url, {
        headers: { "User-Agent": "mAI-Desktop" },
        signal: AbortSignal.timeout(CHECK_FETCH_TIMEOUT_MS),
      });
      if (!manifestResponse.ok) {
        throw new Error(`HTTP ${manifestResponse.status}`);
      }
      manifestText = await manifestResponse.text();
      manifest = parseInstallerManifest(manifestText);
    } catch {
      return {
        hasUpdate: false,
        currentVersion,
        error: "Release non vérifiable : manifeste d'intégrité illisible.",
      };
    }

    // C-09 : exiger systématiquement une clé publique Ed25519 valide ET la
    // signature détachée du manifeste (échec fermé si la clé ou le .sig manque).
    const pinnedManifestKey = resolvePinnedManifestPublicKey();
    if (!pinnedManifestKey) {
      return {
        hasUpdate: false,
        currentVersion,
        error:
          "Release non vérifiable : clé publique de signature du manifeste absente ou invalide.",
      };
    }
    const sigAsset = (release.assets || []).find(
      (a) => a.name === INSTALLER_MANIFEST_SIG_NAME
    );
    if (!sigAsset || !isAllowedInstallerUrl(sigAsset.browser_download_url)) {
      return {
        hasUpdate: false,
        currentVersion,
        error:
          "Release non vérifiable : signature du manifeste d'intégrité absente.",
      };
    }
    let sigText: string;
    try {
      const sigResponse = await fetch(sigAsset.browser_download_url, {
        headers: { "User-Agent": "mAI-Desktop" },
        signal: AbortSignal.timeout(CHECK_FETCH_TIMEOUT_MS),
      });
      if (!sigResponse.ok) {
        throw new Error(`HTTP ${sigResponse.status}`);
      }
      sigText = await sigResponse.text();
    } catch {
      return {
        hasUpdate: false,
        currentVersion,
        error:
          "Release non vérifiable : signature du manifeste d'intégrité illisible.",
      };
    }
    if (
      !verifyInstallerManifestSignature(
        manifestText,
        sigText,
        pinnedManifestKey
      )
    ) {
      return {
        hasUpdate: false,
        currentVersion,
        error:
          "Release non vérifiable : signature du manifeste d'intégrité invalide.",
      };
    }

    const entry = manifest.get(asset.name);
    if (!entry || entry.size !== asset.size) {
      // La taille du manifeste doit concorder avec celle annoncée par l'asset.
      return {
        hasUpdate: false,
        currentVersion,
        error:
          "Release non vérifiable : installeur absent du manifeste d'intégrité.",
      };
    }
    if (!isAllowedInstallerUrl(asset.browser_download_url)) {
      return {
        hasUpdate: false,
        currentVersion,
        error: "URL de téléchargement refusée.",
      };
    }
    if (!isSafeFileName(asset.name)) {
      return {
        hasUpdate: false,
        currentVersion,
        error: "Nom d'installateur refusé.",
      };
    }

    const updateId = registerPendingUpdate({
      fileName: asset.name,
      sha256: entry.sha256,
      size: entry.size,
      url: asset.browser_download_url,
    });

    return {
      currentVersion,
      fileName: asset.name,
      fileSize: entry.size,
      hasUpdate: true,
      latestVersion: release.tag_name,
      publishedAt: release.published_at,
      releaseName: release.name || release.tag_name,
      releaseNotes: release.body || "",
      updateId,
    };
  } catch (err) {
    return {
      hasUpdate: false,
      currentVersion,
      error: `Impossible de contacter GitHub : ${String(err)}`,
    };
  }
}

export async function downloadAndInstallUpdate(
  target: PendingUpdate,
  onProgress: (percent: number, received: number, total: number) => void
): Promise<{ success: boolean; filePath?: string; error?: string }> {
  // BUG-63 : empêche deux téléchargements concurrents vers le même finalPath.
  if (downloadInFlight) {
    return {
      success: false,
      error: "Un téléchargement de mise à jour est déjà en cours.",
    };
  }
  // Garde-fous d'entrée : la cible vient du Main, mais aucune étape n'est
  // censée pouvoir fabriquer une URL ou un nom de fichier arbitraire.
  if (!isAllowedInstallerUrl(target.url)) {
    return { success: false, error: "URL de téléchargement refusée." };
  }
  if (!isSafeFileName(target.fileName)) {
    return { success: false, error: "Nom de fichier d'installateur refusé." };
  }
  if (
    !/^[a-f0-9]{64}$/i.test(target.sha256) ||
    !Number.isFinite(target.size) ||
    target.size <= 0
  ) {
    return { success: false, error: "Manifeste d'intégrité invalide." };
  }

  // C-22 : téléchargement dans un répertoire privé dédié (0o700), fichier
  // temporaire aléatoire ouvert en exclusif/no-follow (O_EXCL | O_NOFOLLOW),
  // contrôle fstat puis renommage atomique avant ouverture.
  downloadInFlight = true;
  const controller = new AbortController();
  activeDownloadController = controller;
  let tempPath: string | null = null;
  let finalPath: string | null = null;
  let fileHandle: fs.promises.FileHandle | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let keepFile = false;

  try {
    const privateUpdatesDir = path.join(app.getPath("userData"), "updates");
    await fs.promises.mkdir(privateUpdatesDir, {
      mode: 0o700,
      recursive: true,
    });
    const dirStat = await fs.promises.lstat(privateUpdatesDir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) {
      return {
        success: false,
        error: "Répertoire temporaire de mise à jour invalide.",
      };
    }
    const safeBaseName = path.basename(target.fileName);
    tempPath = path.join(
      privateUpdatesDir,
      `.tmp-${crypto.randomUUID()}-${safeBaseName}`
    );
    finalPath = path.join(privateUpdatesDir, safeBaseName);

    const connectTimer = setTimeout(
      () => controller.abort(new Error("Délai de connexion dépassé.")),
      CHECK_FETCH_TIMEOUT_MS
    );
    let response: Response;
    try {
      response = await fetch(target.url, {
        headers: { "User-Agent": "mAI-Desktop" },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(connectTimer);
    }

    if (!response.ok) {
      return {
        success: false,
        error: `Échec du téléchargement (${response.status} ${response.statusText})`,
      };
    }

    const contentLength =
      Number(response.headers.get("content-length")) || target.size;
    const body = response.body;

    if (!body) {
      return {
        success: false,
        error: "Flux de données vide lors du téléchargement.",
      };
    }

    const openFlags =
      fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      (fs.constants.O_NOFOLLOW ?? 0);
    fileHandle = await fs.promises.open(tempPath, openFlags, 0o600);
    const activeHandle = fileHandle;

    const hasher = crypto.createHash("sha256");
    let received = 0;
    reader = body.getReader();

    const writeChunk = async (chunk: Buffer) => {
      let offset = 0;
      while (offset < chunk.length) {
        const { bytesWritten } = await activeHandle.write(
          chunk,
          offset,
          chunk.length - offset
        );
        if (bytesWritten <= 0) {
          throw new Error("Écriture incomplète de l'installateur.");
        }
        offset += bytesWritten;
      }
    };

    while (true) {
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const chunkResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          idleTimer = setTimeout(() => {
            controller.abort(new Error("Téléchargement inactif."));
            reject(new Error("Téléchargement interrompu : délai d'inactivité dépassé."));
          }, DOWNLOAD_INACTIVITY_TIMEOUT_MS);
        }),
      ]).finally(() => {
        if (idleTimer) clearTimeout(idleTimer);
      });
      const { done, value } = chunkResult;
      if (done) break;

      if (value) {
        const chunk = Buffer.from(value);
        received += chunk.length;
        if (received > target.size) {
          // BUG-63 : couper explicitement la connexion réseau sur retour anticipé.
          await reader.cancel().catch(() => undefined);
          return {
            success: false,
            error:
              "La taille de l'installateur dépasse celle déclarée dans le manifeste.",
          };
        }
        hasher.update(chunk);
        await writeChunk(chunk);
        const percent =
          contentLength > 0
            ? Math.min(100, Math.round((received / contentLength) * 100))
            : 0;
        onProgress(percent, received, contentLength);
      }
    }

    // Contrôle fstat + intégrité AVANT tout renommage ou ouverture.
    const stat = await activeHandle.stat();
    await activeHandle.close();
    fileHandle = null;

    const digest = hasher.digest("hex");
    if (
      !stat.isFile() ||
      stat.size !== target.size ||
      received !== target.size ||
      digest.toLowerCase() !== target.sha256.toLowerCase()
    ) {
      return {
        success: false,
        error:
          "L'empreinte de l'installateur téléchargé ne correspond pas au manifeste : fichier écarté.",
      };
    }

    // Retirer tout symlink préexistant à la cible finale avant renommage atomique.
    const existingFinal = await fs.promises.lstat(finalPath).catch(() => null);
    if (existingFinal?.isSymbolicLink()) {
      await fs.promises.unlink(finalPath);
    }
    await fs.promises.rename(tempPath, finalPath);
    tempPath = null;

    // Rendre exécutable sur Linux
    if (process.platform === "linux") {
      try {
        fs.chmodSync(finalPath, 0o755);
      } catch {}
    }

    keepFile = true;
    managedInstallerPath = finalPath;

    // Le retour de shell.openPath n'est JAMAIS ignoré : une erreur d'ouverture
    // est un échec, pas un succès silencieux.
    const openError = await shell.openPath(finalPath);
    if (openError) {
      return {
        success: false,
        error: `Impossible d'ouvrir l'installateur : ${openError}`,
      };
    }

    return { success: true, filePath: finalPath };
  } catch (err) {
    // Couper la lecture réseau : sans cela la réponse continue d'être
    // consommée alors que plus personne ne l'écrit sur disque.
    try {
      await reader?.cancel();
    } catch {
      /* flux déjà rompu par l'erreur */
    }
    return {
      success: false,
      error: `Erreur pendant le téléchargement : ${String(err)}`,
    };
  } finally {
    downloadInFlight = false;
    if (activeDownloadController === controller) {
      activeDownloadController = null;
    }
    if (fileHandle) {
      await fileHandle.close().catch(() => undefined);
    }
    if (tempPath) {
      await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
    }
    if (!keepFile && finalPath) {
      await fs.promises.rm(finalPath, { force: true }).catch(() => undefined);
    }
  }
}
