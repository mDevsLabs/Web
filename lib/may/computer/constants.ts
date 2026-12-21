/**
 * Constantes et contrats partagés (client + serveur) pour l'ordinateur de May.
 *
 * Ce module ne contient aucun import `server-only` ni secret afin d'être
 * importable côté interface utilisateur et tests unitaires.
 */

export const GiB = 1024 * 1024 * 1024;
export const MiB = 1024 * 1024;

/** Capacité totale partagée de l'unique VM Instabox (20 Go). */
export const MAY_COMPUTER_VM_TOTAL_BYTES = 20 * GiB;

/** Marge de sécurité minimale devant toujours rester libre sur la VM (2 Go). */
export const MAY_COMPUTER_VM_SAFETY_RESERVE_BYTES = 2 * GiB;

/** Seuil d'occupation à partir duquel le nettoyage agressif + éviction se déclenchent. */
export const MAY_COMPUTER_VM_CLEANUP_TRIGGER_BYTES = 17 * GiB;

/** Plafond d'espace personnel par utilisateur dans la VM (1 Go, non réservé). */
export const MAY_COMPUTER_WORKSPACE_QUOTA_BYTES = 1 * GiB;

/** Durée de vie des fichiers dans l'espace VM et des entrées du journal (7 jours). */
export const MAY_COMPUTER_FILE_TTL_DAYS = 7;
export const MAY_COMPUTER_JOURNAL_TTL_DAYS = 7;

/** Avertissement envoyé avant expiration d'un fichier (24 h avant J+7). */
export const MAY_COMPUTER_EXPIRY_WARNING_HOURS = 24;

/** Durée maximale d'un processus terminal (5 minutes). */
export const MAY_COMPUTER_COMMAND_TIMEOUT_MS = 300_000;

/** Taille maximale bornée de la sortie texte d'une commande terminal. */
export const MAY_COMPUTER_MAX_OUTPUT_CHARS = 24_000;

/** Taille maximale par défaut d'un petit fichier entrant ou téléchargé (10 Mo). */
export const MAY_COMPUTER_DEFAULT_MAX_FILE_BYTES = 10 * MiB;

/** Délai d'inactivité par défaut avant arrêt du conteneur utilisateur (5 min). */
export const MAY_COMPUTER_DEFAULT_IDLE_MINUTES = 5;

/** Image Docker unique partagée par toutes les sessions utilisateur. */
export const MAY_COMPUTER_BASE_IMAGE = "mai-may-computer:1.0.0";

/** Phrase de confirmation forte pour l'effacement manuel de l'espace ordinateur. */
export const MAY_COMPUTER_ERASE_CONFIRMATION = "EFFACER ORDINATEUR";

/** Dimensions canoniques du viewport navigateur dans le conteneur isolé. */
export const MAY_COMPUTER_VIEWPORT_WIDTH = 1280;
export const MAY_COMPUTER_VIEWPORT_HEIGHT = 720;

/** Dossier éphémère en tmpfs dans le conteneur (capture, meta, socket, buffer terminal). */
export const MAY_COMPUTER_LIVE_DIR = "/tmp/may-live";
export const MAY_COMPUTER_LIVE_SOCKET_PATH = `${MAY_COMPUTER_LIVE_DIR}/daemon.sock`;
export const MAY_COMPUTER_LIVE_SCREEN_PATH = `${MAY_COMPUTER_LIVE_DIR}/latest.jpg`;
export const MAY_COMPUTER_LIVE_META_PATH = `${MAY_COMPUTER_LIVE_DIR}/meta.json`;
export const MAY_COMPUTER_LIVE_TERMINAL_PATH = `${MAY_COMPUTER_LIVE_DIR}/terminal.log`;

export const MAY_COMPUTER_OWNER_SCOPES = ["may", "agent"] as const;
export type MayComputerOwnerScope = (typeof MAY_COMPUTER_OWNER_SCOPES)[number];

export type MayComputerDaemonStatus =
  "ready" | "missing" | "starting" | "exec_failed" | "sleeping";

/**
 * Retourne les chemins tmpfs strictement isolés par canal (`may` vs `agent`)
 * à l'intérieur du conteneur utilisateur partageant `/workspace`.
 */
export function computerLivePathsForScope(
  ownerScope: MayComputerOwnerScope = "may"
) {
  const scope: MayComputerOwnerScope = ownerScope === "agent" ? "agent" : "may";
  const liveDir = `${MAY_COMPUTER_LIVE_DIR}/${scope}`;
  return {
    daemonErrPath: `${liveDir}/daemon.err`,
    liveDir,
    metaPath: `${liveDir}/meta.json`,
    screenPath: `${liveDir}/latest.jpg`,
    socketPath: `${liveDir}/daemon.sock`,
    terminalPath: `${liveDir}/terminal.log`,
  };
}

/** Plafonds stricts pour garder la RAM et le tmpfs 128 Mo parfaitement maîtrisés. */
export const MAY_COMPUTER_TERMINAL_BUFFER_MAX_BYTES = 64 * 1024;
export const MAY_COMPUTER_SCREEN_MAX_BYTES = 512 * 1024;

export const MAY_COMPUTER_CONTROL_OWNERS = ["ai", "user"] as const;
export type MayComputerControlOwner =
  (typeof MAY_COMPUTER_CONTROL_OWNERS)[number];

export const MAY_COMPUTER_ACTIVE_SURFACES = [
  "none",
  "browser",
  "terminal",
] as const;
export type MayComputerActiveSurface =
  (typeof MAY_COMPUTER_ACTIVE_SURFACES)[number];

export const MAY_COMPUTER_ALLOWED_KEYS = [
  "Enter",
  "Backspace",
  "Delete",
  "Tab",
  "Escape",
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
] as const;
export type MayComputerAllowedKey = (typeof MAY_COMPUTER_ALLOWED_KEYS)[number];

export const MAY_COMPUTER_WORKSPACE_STATUSES = [
  "active",
  "evicted",
  "erased",
] as const;
export type MayComputerWorkspaceStatus =
  (typeof MAY_COMPUTER_WORKSPACE_STATUSES)[number];

export const MAY_COMPUTER_FILE_ORIGINS = [
  "created_by_may",
  "uploaded_by_user",
  "downloaded_web",
] as const;
export type MayComputerFileOrigin = (typeof MAY_COMPUTER_FILE_ORIGINS)[number];

export const MAY_COMPUTER_SCAN_STATUSES = [
  "pending",
  "clean",
  "rejected",
] as const;
export type MayComputerScanStatus = (typeof MAY_COMPUTER_SCAN_STATUSES)[number];

export const MAY_COMPUTER_SESSION_STATUSES = [
  "queued",
  "starting",
  "active",
  "stopping",
  "completed",
  "failed",
  "cancelled",
] as const;
export type MayComputerSessionStatus =
  (typeof MAY_COMPUTER_SESSION_STATUSES)[number];

export const MAY_COMPUTER_QUEUE_STATUSES = [
  "waiting",
  "admitted",
  "cancelled",
  "expired",
] as const;
export type MayComputerQueueStatus =
  (typeof MAY_COMPUTER_QUEUE_STATUSES)[number];

export const MAY_COMPUTER_JOURNAL_STEP_TYPES = [
  "browser_open",
  "browser_action",
  "download",
  "terminal",
  "file",
  "queue",
  "system",
] as const;
export type MayComputerJournalStepType =
  (typeof MAY_COMPUTER_JOURNAL_STEP_TYPES)[number];

export const MAY_COMPUTER_INCIDENT_KINDS = [
  "vm_unreachable",
  "vm_deleted",
  "disk_pressure",
  "abuse_detected",
] as const;
export type MayComputerIncidentKind =
  (typeof MAY_COMPUTER_INCIDENT_KINDS)[number];

export const MAY_COMPUTER_INCIDENT_STATUSES = ["open", "resolved"] as const;
export type MayComputerIncidentStatus =
  (typeof MAY_COMPUTER_INCIDENT_STATUSES)[number];

export type MayComputerLiveSummaryDTO = {
  activeSurface: MayComputerActiveSurface;
  controlOwner: MayComputerControlOwner;
  currentActionFr: string | null;
  currentSite: string | null;
  currentTitle: string | null;
  hasScreen: boolean;
  screenUpdatedAt: string | null;
};

export type MayComputerLiveStateDTO = {
  activeSurface: MayComputerActiveSurface;
  available: boolean;
  controlChangedAt: string | null;
  controlOwner: MayComputerControlOwner;
  controlPauseReason: string | null;
  currentActionFr: string | null;
  currentSite: string | null;
  currentTitle: string | null;
  currentUrl: string | null;
  daemonAvailable: boolean;
  daemonDiagnostic?: string | null;
  daemonStatus?: MayComputerDaemonStatus;
  hasScreen: boolean;
  incidentMessage: string | null;
  ownerScope?: MayComputerOwnerScope;
  queue: {
    estimatedWaitSeconds: number;
    position: number;
    status: MayComputerQueueStatus;
  } | null;
  screenSeq: number;
  screenUpdatedAt: string | null;
  session: {
    id: string;
    lastActivityAt: string | null;
    startedAt: string | null;
    status: MayComputerSessionStatus;
    updatedAt: string | null;
  } | null;
  terminalTail: string | null;
  viewportHeight: number;
  viewportWidth: number;
  vmStatus: string | null;
  workspace: {
    fileCount: number;
    lastActivityAt: string | null;
    quotaBytes: number;
    status: MayComputerWorkspaceStatus;
    usedBytes: number;
  };
};

export type MayComputerUserInputPayload =
  | {
      action: "clickAt";
      button?: "left" | "middle" | "right";
      x: number;
      y: number;
    }
  | {
      action: "wheel";
      deltaX: number;
      deltaY: number;
    }
  | {
      action: "key";
      key: MayComputerAllowedKey;
    }
  | {
      action: "typeText";
      text: string;
    }
  | {
      action: "open";
      url: string;
    }
  | {
      action: "back" | "forward" | "reload" | "snapshot";
    }
  | {
      action: "terminal";
      command: string;
    };

export type MayComputerPublicStatusDTO = {
  available: boolean;
  incidentMessage: string | null;
  live?: MayComputerLiveSummaryDTO;
  queue: {
    estimatedWaitSeconds: number;
    position: number;
    status: MayComputerQueueStatus;
  } | null;
  session: {
    lastActivityAt: string | null;
    startedAt: string | null;
    status: MayComputerSessionStatus;
    updatedAt: string | null;
  } | null;
  /** État réel de la VM cloud (ex. `running`, `suspended`, `stopped`). */
  vmStatus?: string | null;
  workspace: {
    fileCount: number;
    lastActivityAt: string | null;
    quotaBytes: number;
    status: MayComputerWorkspaceStatus;
    usedBytes: number;
  };
};

export type MayComputerPublicFileDTO = {
  createdAt: string;
  expiresAt: string;
  id: string;
  mimeType: string;
  origin: MayComputerFileOrigin;
  path: string;
  scanStatus: MayComputerScanStatus;
  sizeBytes: number;
  warningSentAt: string | null;
};

export type MayComputerPublicJournalEntryDTO = {
  createdAt: string;
  expiresAt: string;
  id: string;
  stepType: MayComputerJournalStepType;
  summaryFr: string;
  visitedSite: string | null;
};

export function mayIdempotencyKeyForExpiryWarning(
  userId: string,
  dayKey: string
): string {
  return `may:computer-expiry-warn:${userId}:${dayKey}`;
}
