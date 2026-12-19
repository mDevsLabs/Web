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

export type MayComputerPublicStatusDTO = {
  available: boolean;
  incidentMessage: string | null;
  queue: {
    estimatedWaitSeconds: number;
    position: number;
    status: MayComputerQueueStatus;
  } | null;
  session: {
    startedAt: string | null;
    status: MayComputerSessionStatus;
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
