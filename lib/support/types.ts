// Types, constantes et décisions du support, partagés par l'application hôte
// (`app/(chat)/site`) et par l'application Site (`apps/site`).
//
// POURQUOI ce module : les deux arborescences du support étaient dupliquées et
// avaient DIVERGÉ (helpers d'autorisation différents, listes MIME différentes —
// `BUG-H03` existait en double). Types, limites d'attachement et transitions de
// statut vivent maintenant ici, en un seul endroit, sans aucun import serveur :
// le fichier est utilisable par un composant client comme par une action.

export type SupportTicketStatus =
  | "open"
  | "in_progress"
  | "waiting_user"
  | "resolved"
  | "closed"
  | "reopened"
  | "archived";

export type SupportPriority = "low" | "medium" | "high" | "urgent";

export interface SupportTicket {
  archived_at?: string | null;
  attachments?: SupportAttachment[];
  category: string;
  created_at: string;
  description: string;
  id: string;
  is_archived?: boolean;
  message_count?: number;
  metadata?: any;
  priority: SupportPriority;
  project: string;
  resolved_at: string | null;
  status: SupportTicketStatus;
  ticket_number: number;
  title: string;
  updated_at: string;
  user_email: string;
  user_id: string;
  user_name: string;
  user_tier: string;
}

export interface SupportMessage {
  action_type:
    | "message"
    | "status_change"
    | "priority_change"
    | "created"
    | "title_change"
    | "archived"
    | "unarchived"
    | "deleted";
  attachments?: SupportAttachment[];
  created_at: string;
  id: string;
  is_ai_generated?: boolean;
  is_edited?: boolean;
  message: string;
  sender_email: string;
  sender_id: string;
  sender_name: string;
  sender_role: "user" | "admin" | "system";
  ticket_id: string;
}

export interface SupportAttachment {
  created_at: string;
  file_key: string;
  file_name: string;
  file_size: number;
  file_url: string;
  id: string;
  message_id?: string | null;
  mime_type: string;
  ticket_id: string;
  uploader_email?: string;
  uploader_id: string;
  uploader_role: "user" | "admin";
}

// Limites fichiers support (Z1 Storage)
export const SUPPORT_ATTACHMENT_LIMITS = {
  ALLOWED_EXTS: [
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".gif",
    ".pdf",
    ".txt",
    ".md",
  ] as const,
  ALLOWED_MIMES: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
    "text/markdown",
  ] as const,
  MAX_FILE_SIZE: 8 * 1024 * 1024, // 8 Mo
  MAX_FILES_PER_ROLE_PER_TICKET: 5, // 5 user + 5 admin par conversation
  // Uploads sans ticket (« pending ») : plafond cumulé par utilisateur sur
  // 24 h, aligné sur le TTL de la purge. Sans lui, `ticketId` optionnel
  // permettait de déposer un nombre illimité d'objets jamais rattachés.
  MAX_PENDING_BYTES_PER_USER: 40 * 1024 * 1024, // 40 Mo
  MAX_PENDING_FILES_PER_USER: 10,
  PENDING_TTL_HOURS: 24,
} as const;

export function isAllowedSupportMime(mime: string, fileName?: string): boolean {
  const normalized = (mime || "").trim().toLowerCase();
  const allowedMimes =
    SUPPORT_ATTACHMENT_LIMITS.ALLOWED_MIMES as readonly string[];
  if (allowedMimes.includes(normalized)) return true;
  // Certains navigateurs envoient application/octet-stream (ou rien) pour du texte : vérifier l'extension
  if (!normalized || normalized === "application/octet-stream") {
    if (fileName) {
      const ext = `.${(fileName.split(".").pop() || "").toLowerCase()}`;
      return (
        SUPPORT_ATTACHMENT_LIMITS.ALLOWED_EXTS as readonly string[]
      ).includes(ext);
    }
  }
  return false;
}

const SUPPORT_IMAGE_TYPES = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

// Types actifs : refusés même si le contenu est par ailleurs une image saine.
const SUPPORT_BLOCKED_MIME_TYPES = new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-javascript",
  "application/xhtml+xml",
  "application/xml",
  "image/svg+xml",
  "text/html",
  "text/javascript",
  "text/xml",
]);

export type SupportFileInspection =
  | {
      contentType: string;
      disposition: "attachment" | "inline";
      ok: true;
    }
  | { error: string; ok: false };

function normalizeMime(value: string | null | undefined): string {
  return String(value || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

// Sniffing local : ce module est aussi embarqué côté client, il ne doit pas
// tirer de dépendance serveur dans le bundle.
function sniffSupportImage(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;
  const ascii = (offset: number, length: number): string =>
    bytes.length < offset + length
      ? ""
      : String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") {
    return "image/gif";
  }
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    return "image/webp";
  }
  return null;
}

function isPdfSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

/** Texte UTF-8 valide, sans octet NUL (un binaire n'est pas du texte). */
function isPlainUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  for (const byte of bytes) {
    if (byte === 0) return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * Décide du type RÉEL d'une pièce jointe support à partir des octets, jamais
 * du `type` déclaré par le navigateur (CWE-434 : un HTML renommé `.png` et
 * déclaré `image/png` ne doit pas être déposé puis re-servi comme image).
 *
 * Le MIME détecté devient le `Content-Type` servi : images raster et PDF en
 * liste blanche, texte UTF-8, tout le reste refusé.
 */
export function inspectSupportFile(params: {
  bytes: Uint8Array;
  declaredType?: string | null;
  fileName?: string | null;
}): SupportFileInspection {
  const bytes = params.bytes;
  if (!bytes || bytes.length === 0) {
    return { error: "Fichier vide.", ok: false };
  }

  const declared = normalizeMime(params.declaredType);
  if (SUPPORT_BLOCKED_MIME_TYPES.has(declared)) {
    return { error: "Type de fichier actif non autorisé.", ok: false };
  }
  const fileName = String(params.fileName || "");
  const declaredExt = `.${(fileName.split(".").pop() || "").toLowerCase()}`;
  if (
    [".html", ".htm", ".svg", ".js", ".mjs", ".xhtml", ".xml"].includes(
      declaredExt
    )
  ) {
    return { error: "Type de fichier actif non autorisé.", ok: false };
  }

  // 1. Image raster : la signature binaire tranche.
  const sniffedImage = sniffSupportImage(bytes);
  if (sniffedImage) {
    if (!SUPPORT_IMAGE_TYPES.has(sniffedImage)) {
      return {
        error: "Format d'image non autorisé (JPEG, PNG, WebP ou GIF).",
        ok: false,
      };
    }
    return { contentType: sniffedImage, disposition: "inline", ok: true };
  }

  // 2. PDF authentique (signature `%PDF-`), servi en pièce jointe.
  if (isPdfSignature(bytes)) {
    if (declared && declared !== "application/pdf") {
      return {
        error: "Le contenu PDF ne correspond pas au type déclaré.",
        ok: false,
      };
    }
    return {
      contentType: "application/pdf",
      disposition: "attachment",
      ok: true,
    };
  }

  // 3. Texte : UTF-8 strict, sans NUL. Un HTML déguisé en .txt reste servi
  //    en `text/plain` + attachment, donc inerte.
  const declaredIsTextual =
    !declared ||
    declared === "application/octet-stream" ||
    declared.startsWith("text/");
  if (declaredIsTextual && isPlainUtf8Text(bytes)) {
    const contentType = /\.(md|markdown)$/i.test(fileName)
      ? "text/markdown"
      : "text/plain";
    return { contentType, disposition: "attachment", ok: true };
  }

  return {
    error:
      "Le contenu ne correspond pas à un type autorisé (images JPEG/PNG/WebP/GIF, PDF, texte ou Markdown).",
    ok: false,
  };
}

export const SUPPORT_STATUS_LABELS: Record<SupportTicketStatus, string> = {
  archived: "Archivé",
  closed: "Fermé",
  in_progress: "En cours de traitement",
  open: "Ouvert",
  reopened: "Réouvert",
  resolved: "Résolu",
  waiting_user: "En attente de l'utilisateur",
};

// Statuts terminaux : seule transition autorisée = reopened
export function isTerminalStatus(status: string): boolean {
  return status === "resolved" || status === "closed";
}

export function getAllowedStatusTransitions(
  currentStatus: SupportTicketStatus
): SupportTicketStatus[] {
  if (isTerminalStatus(currentStatus)) {
    return ["reopened"];
  }
  if (currentStatus === "reopened") {
    // après réouverture, retour cycle normal
    return [
      "open",
      "in_progress",
      "waiting_user",
      "resolved",
      "closed",
      "archived",
    ];
  }
  if (currentStatus === "archived") {
    return ["open", "reopened"]; // désarchiver
  }
  return [
    "open",
    "in_progress",
    "waiting_user",
    "resolved",
    "closed",
    "reopened",
    "archived",
  ];
}

export interface SupportDashboardStats {
  archived: number;
  avgResolutionHours: number | null;
  closed: number;
  inProgress: number;
  open: number;
  reopened: number;
  resolutionRate: number | null;
  resolved: number;
  total: number;
  totalWithArchived: number;
  waiting: number;
}

export interface SupportDashboardResult {
  activeCount: number;
  activeTickets: SupportTicket[];
  authenticated: boolean;
  error?: string;
  historyTickets: SupportTicket[];
  isAdmin: boolean;
  stats: SupportDashboardStats | null;
  success: boolean;
}

export interface SupportTicketsListResult {
  error?: string;
  isAdmin?: boolean;
  success: boolean;
  tickets: SupportTicket[];
}

export interface SupportTicketDetailsResult {
  attachments?: SupportAttachment[];
  error?: string;
  isAdmin?: boolean;
  messages?: SupportMessage[];
  success: boolean;
  ticket?: SupportTicket;
}

// ── Statistiques (dashboard admin) ─────────────────────────────────────────
// Ces types vivaient dans `components/site/support/stats/stats-types.ts` : ils
// sont ici pour que le module partagé n'importe jamais depuis `components/`.
export type SupportTimelineDatum = {
  crees: number;
  date: string;
  resolus: number;
};

export type SupportProjectDatum = {
  name: string;
  value: number;
};

export type SupportPriorityDatum = {
  color?: string;
  key?: string;
  name: string;
  value: number;
};

export type SupportCategoryDatum = {
  name: string;
  value: number;
};

export type SupportStatsData = {
  archived?: number;
  avgResolutionHours?: number | null;
  byCategory?: SupportCategoryDatum[];
  byPriority?: SupportPriorityDatum[];
  byProject?: SupportProjectDatum[];
  closed?: number;
  inProgress?: number;
  open?: number;
  reopened?: number;
  resolutionRate?: number | null;
  resolved?: number;
  timeline?: SupportTimelineDatum[];
  total?: number;
  totalWithArchived?: number;
  waiting?: number;
};

export type SupportStatsResult = {
  error?: string;
  isAdmin?: boolean;
  stats?: SupportStatsData;
  success: boolean;
};
