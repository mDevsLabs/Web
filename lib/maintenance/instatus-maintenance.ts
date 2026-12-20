/**
 * Synchronisation des fenêtres de maintenance depuis l'API Instatus.
 *
 * Ordre de lecture :
 *   1. API REST Instatus authentifiée si `INSTATUS_API_KEY` et `INSTATUS_PAGE_ID`
 *      sont renseignés (données détaillées : message, durée, statut, dates) ;
 *   2. Flux public `summary.json` (`INSTATUS_SUMMARY_URL`, défaut
 *      `https://mai.instatus.com/summary.json`) sans secret requis.
 *
 * En cas d'échec réseau, de timeout ou de réponse invalide, retourne `ok: false`
 * afin que `maintenance-service.ts` bascule automatiquement sur le fallback
 * (Edge Config / Redis / base de données PostgreSQL).
 */

import type { MaintenancePhase, MaintenanceRecord } from "./types";

const DEFAULT_INSTATUS_SUMMARY_URL = "https://mai.instatus.com/summary.json";
const DEFAULT_INSTATUS_PAGE_URL = "https://mai.instatus.com/";
const INSTATUS_REQUEST_TIMEOUT_MS = 2500;
const DEFAULT_DURATION_MINUTES = 60;

type JsonRecord = Record<string, unknown>;

export type InstatusFetchResult = {
  ok: boolean;
  maintenance: MaintenanceRecord | null;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeHttpUrl(value: unknown): string | undefined {
  const candidate = asNonEmptyString(value);
  if (!candidate) {
    return undefined;
  }
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function parseDurationMinutes(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.round(raw);
  }
  if (typeof raw === "string") {
    const parsed = Number.parseFloat(raw.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return DEFAULT_DURATION_MINUTES;
}

/**
 * Normalise un statut Instatus brut (`NOTSTARTEDYET`, `INPROGRESS`, `COMPLETED`, …)
 * vers la phase interne mAI.
 */
export function normalizeInstatusMaintenanceStatus(
  rawStatus: unknown
): MaintenancePhase | null {
  const normalized = asNonEmptyString(rawStatus)
    ?.toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (!normalized) {
    return null;
  }

  switch (normalized) {
    case "INPROGRESS":
    case "IN_PROGRESS":
    case "UNDERMAINTENANCE":
    case "UNDER_MAINTENANCE":
      return "in_progress";
    case "NOTSTARTEDYET":
    case "NOT_STARTED_YET":
    case "SCHEDULED":
      return "scheduled";
    case "COMPLETED":
    case "RESOLVED":
    case "DONE":
      return "completed";
    case "CANCELLED":
    case "CANCELED":
      return "cancelled";
    default:
      return null;
  }
}

function parseInstatusEntry(
  raw: unknown,
  fallbackUrl: string
): MaintenanceRecord | null {
  if (!isRecord(raw)) {
    return null;
  }

  const id = asNonEmptyString(raw.id);
  const name = asNonEmptyString(raw.name) ?? asNonEmptyString(raw.title);
  const startRaw = asNonEmptyString(raw.start) ?? asNonEmptyString(raw.startAt);
  if (!id || !name || !startRaw) {
    return null;
  }

  const startDate = new Date(startRaw);
  if (Number.isNaN(startDate.getTime())) {
    return null;
  }

  const rawStatus = asNonEmptyString(raw.status)?.toUpperCase() ?? "";
  const phase = normalizeInstatusMaintenanceStatus(rawStatus);
  if (phase === "completed" || phase === "cancelled") {
    return null;
  }

  const durationMinutes = parseDurationMinutes(raw.duration);
  const explicitEndRaw =
    asNonEmptyString(raw.end) ?? asNonEmptyString(raw.endAt);
  const parsedExplicitEnd = explicitEndRaw ? new Date(explicitEndRaw) : null;
  const endDate =
    parsedExplicitEnd && !Number.isNaN(parsedExplicitEnd.getTime())
      ? parsedExplicitEnd
      : new Date(startDate.getTime() + durationMinutes * 60_000);

  const computedDuration = Math.max(
    1,
    Math.round((endDate.getTime() - startDate.getTime()) / 60_000)
  );

  // L'API REST renvoie `message` (ou des mises à jour `incidentUpdates`) ;
  // `summary.json` peut ne pas porter de description détaillée.
  let description =
    asNonEmptyString(raw.message) ?? asNonEmptyString(raw.description) ?? "";
  if (!description && Array.isArray(raw.incidentUpdates)) {
    const latestUpdate = raw.incidentUpdates.find(
      (entry) => isRecord(entry) && asNonEmptyString(entry.message)
    ) as JsonRecord | undefined;
    description = asNonEmptyString(latestUpdate?.message) ?? "";
  }
  if (!description) {
    description =
      "Nos serveurs font actuellement l'objet d'une opération de maintenance suivie sur notre page de statut Instatus.";
  }

  const updatedRaw =
    asNonEmptyString(raw.updatedAt) ?? asNonEmptyString(raw.updated_at);
  const updatedDate = updatedRaw ? new Date(updatedRaw) : startDate;
  const createdRaw =
    asNonEmptyString(raw.createdAt) ?? asNonEmptyString(raw.created_at);
  const createdDate = createdRaw ? new Date(createdRaw) : startDate;

  return {
    accessCode: "",
    createdAt: Number.isNaN(createdDate.getTime())
      ? startDate.toISOString()
      : createdDate.toISOString(),
    description,
    durationMinutes:
      typeof raw.duration === "undefined" ? computedDuration : durationMinutes,
    endAt: endDate.toISOString(),
    externalStatus: rawStatus || undefined,
    id: `instatus:${id}`,
    isActive: true,
    name,
    source: "instatus",
    startAt: startDate.toISOString(),
    statusUrl: safeHttpUrl(raw.url) ?? fallbackUrl,
    updatedAt: Number.isNaN(updatedDate.getTime())
      ? startDate.toISOString()
      : updatedDate.toISOString(),
  };
}

function pickPriorityMaintenance(
  entries: MaintenanceRecord[],
  nowMs: number
): MaintenanceRecord | null {
  if (entries.length === 0) {
    return null;
  }

  const classified = entries
    .map((entry) => {
      const normalized = normalizeInstatusMaintenanceStatus(
        entry.externalStatus
      );
      const startMs = new Date(entry.startAt).getTime();
      const endMs = new Date(entry.endAt).getTime();

      if (normalized === "in_progress") {
        return { entry, endMs, priority: 0, startMs };
      }
      if (normalized === "scheduled") {
        // Si l'heure de début est déjà passée sans bascule manuelle Instatus,
        // on laisse `endMs` trancher tant que la fenêtre n'est pas expirée.
        if (nowMs >= startMs && nowMs < endMs) {
          return { entry, endMs, priority: 0, startMs };
        }
        if (nowMs < startMs) {
          return { entry, endMs, priority: 1, startMs };
        }
        return null;
      }
      if (nowMs >= startMs && nowMs < endMs) {
        return { entry, endMs, priority: 0, startMs };
      }
      if (nowMs < startMs) {
        return { entry, endMs, priority: 1, startMs };
      }
      return null;
    })
    .filter(
      (
        item
      ): item is {
        entry: MaintenanceRecord;
        endMs: number;
        priority: number;
        startMs: number;
      } => item !== null
    );

  if (classified.length === 0) {
    return null;
  }

  classified.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.priority === 0 ? a.endMs - b.endMs : a.startMs - b.startMs;
  });

  return classified[0].entry;
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string>
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    INSTATUS_REQUEST_TIMEOUT_MS
  );
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json", ...headers },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Instatus HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromInstatusRestApi(): Promise<InstatusFetchResult | null> {
  const apiKey = process.env.INSTATUS_API_KEY?.trim();
  const pageId = process.env.INSTATUS_PAGE_ID?.trim();
  if (!apiKey || !pageId) {
    return null;
  }

  try {
    const payload = await fetchJsonWithTimeout(
      `https://api.instatus.com/v1/${encodeURIComponent(pageId)}/maintenances`,
      { Authorization: `Bearer ${apiKey}` }
    );
    const list = Array.isArray(payload)
      ? payload
      : isRecord(payload) && Array.isArray(payload.maintenances)
        ? payload.maintenances
        : null;
    if (!list) {
      throw new Error("Format de réponse API REST Instatus invalide");
    }

    const fallbackUrl =
      safeHttpUrl(process.env.INSTATUS_PAGE_URL) ?? DEFAULT_INSTATUS_PAGE_URL;
    const parsed = list
      .map((item) => parseInstatusEntry(item, fallbackUrl))
      .filter((item): item is MaintenanceRecord => item !== null);
    return {
      maintenance: pickPriorityMaintenance(parsed, Date.now()),
      ok: true,
    };
  } catch (error) {
    console.warn(
      "[maintenance] API REST Instatus indisponible, repli sur summary.json :",
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

async function fetchFromInstatusSummary(): Promise<InstatusFetchResult> {
  const summaryUrl =
    safeHttpUrl(process.env.INSTATUS_SUMMARY_URL) ??
    DEFAULT_INSTATUS_SUMMARY_URL;

  try {
    const payload = await fetchJsonWithTimeout(summaryUrl, {});
    if (!isRecord(payload)) {
      throw new Error("Réponse summary.json Instatus invalide");
    }

    const page = isRecord(payload.page) ? payload.page : {};
    const fallbackUrl = safeHttpUrl(page.url) ?? DEFAULT_INSTATUS_PAGE_URL;
    const rawMaintenances = Array.isArray(payload.activeMaintenances)
      ? payload.activeMaintenances
      : [];

    const parsed = rawMaintenances
      .map((item) => parseInstatusEntry(item, fallbackUrl))
      .filter((item): item is MaintenanceRecord => item !== null);

    return {
      maintenance: pickPriorityMaintenance(parsed, Date.now()),
      ok: true,
    };
  } catch (error) {
    console.warn(
      "[maintenance] Flux public Instatus indisponible, repli sur la base :",
      error instanceof Error ? error.message : String(error)
    );
    return { maintenance: null, ok: false };
  }
}

/**
 * Interroge Instatus (API REST authentifiée si configurée, sinon `summary.json`)
 * pour synchroniser le nom, la description, la durée, le statut et les dates
 * d'une maintenance active ou programmée.
 */
export async function fetchMaintenanceFromInstatus(): Promise<InstatusFetchResult> {
  if (
    process.env.INSTATUS_MAINTENANCE_SYNC === "false" ||
    process.env.INSTATUS_MAINTENANCE_SYNC === "0"
  ) {
    return { maintenance: null, ok: false };
  }

  const restResult = await fetchFromInstatusRestApi();
  if (restResult?.ok) {
    return restResult;
  }

  return fetchFromInstatusSummary();
}
