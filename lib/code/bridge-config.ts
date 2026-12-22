/**
 * Configuration unique et caps techniques du pont CLI ↔ mAI Web.
 *
 * Module pur sans dépendance serveur ni client afin que les routes API, les
 * composants Web et les tests partagent les mêmes bornes sans duplication.
 */

/** Plafond produit : 5 appareils enregistrés par compte, tous forfaits (CLI-D25). */
export const MAX_DEVICES_PER_ACCOUNT = 5;

/** Durée glissante d'une session CLI persistante en jours (CLI-D23). */
export const CLI_SESSION_TTL_DAYS = 30;
export const CLI_SESSION_TTL_MS = CLI_SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

/** Durée de validité d'un défi de connexion par navigateur (CLI-D22). */
export const CLI_BROWSER_LOGIN_TTL_MS = 5 * 60 * 1000;

/** Rétention des diffs et sorties de commandes synchronisés en jours (CLI-D38). */
export const SYNCED_DIFF_RETENTION_DAYS = 90;
export const SYNCED_DIFF_RETENTION_MS =
  SYNCED_DIFF_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** Caps techniques de troncature pour la synchronisation et l'explorateur Web. */
export const MAX_SYNC_DIFF_BYTES = 256 * 1024;
export const MAX_SYNC_COMMAND_OUTPUT_BYTES = 64 * 1024;
export const MAX_EXPLORER_FILE_BYTES = 512 * 1024;
export const MAX_EXPLORER_ENTRIES = 250;
export const MAX_PLAN_DELIVERABLE_BYTES = 512 * 1024;
export const MAY_CLI_INITIAL_HISTORY_LIMIT = 20;

/** Sécurité des requêtes distantes (SEC-2) : fenêtre anti-rejeu. */
export const REMOTE_REQUEST_TIMESTAMP_WINDOW_MS = 60_000;
export const REMOTE_NONCE_CACHE_MAX_ENTRIES = 10_000;

/** Présence économe en CU (DEV-2) : intervalle minimal entre heartbeats. */
export const DEVICE_HEARTBEAT_MIN_INTERVAL_MS = 60_000;
export const DEVICE_ONLINE_STALE_MS = 3 * 60 * 1000;

/** Versioning du protocole de contrôle à distance (CLI-D27). */
export const CURRENT_REMOTE_PROTOCOL_VERSION = 1;
export const MIN_REMOTE_PROTOCOL_VERSION = 1;

/** Concurrence locale selon les ressources de la machine (CLI-D31). */
export const MAX_CONCURRENT_RUNS_HARD_CAP = 6;

export type DeviceAvailabilityMode = "background_service" | "cli_open_only";
export type DevicePresenceStatus = "online" | "offline" | "cli_open_only";
export type DeviceAutoApproveMode = "off" | "auto" | "yolo";
export type ConversationExecutionTarget = "cloud" | "device";

/**
 * Calcule le plafond de runs simultanés recommandés selon les ressources
 * matérielles déclarées par l'appareil, toujours borné par `MAX_CONCURRENT_RUNS_HARD_CAP`.
 */
export function computeMaxConcurrentRuns(resources: {
  cpuCount?: number | null;
  totalRamMb?: number | null;
}): number {
  const cpus =
    typeof resources.cpuCount === "number" &&
    Number.isFinite(resources.cpuCount)
      ? Math.max(1, Math.floor(resources.cpuCount))
      : 2;
  const ramGb =
    typeof resources.totalRamMb === "number" &&
    Number.isFinite(resources.totalRamMb)
      ? Math.max(1, Math.floor(resources.totalRamMb / 1024))
      : 4;

  const byCpu = Math.max(1, Math.floor(cpus / 2));
  const byRam = Math.max(1, Math.floor(ramGb / 4));
  return Math.min(
    MAX_CONCURRENT_RUNS_HARD_CAP,
    Math.max(1, Math.min(byCpu, byRam))
  );
}

/**
 * Tronque un texte UTF-8 à une taille maximale en octets en signalant
 * explicitement la troncature (aucune coupure silencieuse).
 */
export function truncateUtf8WithNotice(
  value: string,
  maxBytes: number,
  notice = "\n… [contenu tronqué au plafond technique]"
): { text: string; truncated: boolean; originalBytes: number } {
  const originalBytes = Buffer.byteLength(value, "utf8");
  if (originalBytes <= maxBytes) {
    return { originalBytes, text: value, truncated: false };
  }
  const noticeBytes = Buffer.byteLength(notice, "utf8");
  const budget = Math.max(0, maxBytes - noticeBytes);
  const sliced = Buffer.from(value, "utf8")
    .subarray(0, budget)
    .toString("utf8");
  return {
    originalBytes,
    text: `${sliced}${notice}`,
    truncated: true,
  };
}

/**
 * Liste vérifiée des 12 cibles OS / architecture prises en charge par le CLI
 * (issue de `apps/code/packages/cli/script/build.ts`, CLI-D42).
 */
export const SUPPORTED_CLI_TARGETS = [
  { abi: "glibc", arch: "arm64", os: "linux" },
  { abi: "glibc", arch: "x64", os: "linux" },
  { abi: "glibc", arch: "x64-baseline", os: "linux" },
  { abi: "musl", arch: "arm64", os: "linux" },
  { abi: "musl", arch: "x64", os: "linux" },
  { abi: "musl", arch: "x64-baseline", os: "linux" },
  { arch: "arm64", os: "darwin" },
  { arch: "x64", os: "darwin" },
  { arch: "x64-baseline", os: "darwin" },
  { arch: "arm64", os: "win32" },
  { arch: "x64", os: "win32" },
  { arch: "x64-baseline", os: "win32" },
] as const;
