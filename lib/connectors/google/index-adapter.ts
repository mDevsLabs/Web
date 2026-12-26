import "server-only";

import { safeFetchText } from "@/lib/web/safe-fetch";
import type {
  ConnectorIndexAdapter,
  IndexableConnectorItem,
} from "../index/types";

/**
 * Adaptateur d'indexation Google borné (GO-5) :
 * - Gmail : métadonnées + extraits courts des 25 derniers messages uniquement ;
 *   jamais l'intégralité de la boîte mail.
 * - Calendar : événements sur une fenêtre glissante (-7j à +30j).
 * - Drive : métadonnées des 30 derniers fichiers modifiés (sans téléchargement complet).
 */

async function gGet<T>(url: string, token: string): Promise<T | null> {
  const origin = new URL(url).origin;
  const res = await safeFetchText(url, {
    allowedProtocols: ["https:"],
    headers: { Authorization: `Bearer ${token}` },
    maxBytes: 512_000,
    maxRedirects: 0,
    method: "GET",
    timeoutMs: 12_000,
    tokenOriginAllowlist: [origin],
  });
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as T;
  } catch {
    return null;
  }
}

async function syncGmail(
  accessToken: string,
  maxItems: number
): Promise<IndexableConnectorItem[]> {
  const cap = Math.min(maxItems, 25);
  const list = await gGet<{
    messages?: Array<{ id: string; threadId: string }>;
  }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${cap}`,
    accessToken
  );
  const items: IndexableConnectorItem[] = [];
  for (const ref of list?.messages ?? []) {
    const msg = await gGet<Record<string, unknown>>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
      accessToken
    );
    if (!msg) continue;
    const headers =
      (
        msg.payload as
          | { headers?: Array<{ name?: string; value?: string }> }
          | undefined
      )?.headers ?? [];
    const subject =
      headers.find((h) => h.name === "Subject")?.value ?? "(Sans objet)";
    const from = headers.find((h) => h.name === "From")?.value ?? "";
    const date = headers.find((h) => h.name === "Date")?.value ?? "";
    items.push({
      excerpt: `${from} — ${String(msg.snippet ?? "").slice(0, 600)}`,
      externalId: `gmail:${ref.id}`,
      itemType: "email",
      metadata: { from, threadId: ref.threadId },
      provider: "google",
      service: "gmail",
      sourceUpdatedAt:
        date && Number.isFinite(Date.parse(date)) ? new Date(date) : null,
      title: subject,
      url: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(ref.threadId)}`,
    });
  }
  return items;
}

async function syncCalendar(
  accessToken: string,
  maxItems: number
): Promise<IndexableConnectorItem[]> {
  const now = Date.now();
  const timeMin = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const timeMax = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  const cap = Math.min(maxItems, 50);
  const data = await gGet<{ items?: Record<string, unknown>[] }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=${cap}&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`,
    accessToken
  );
  return (data?.items ?? []).map((ev) => {
    const start =
      (ev.start as { date?: string; dateTime?: string } | undefined)
        ?.dateTime ??
      (ev.start as { date?: string } | undefined)?.date ??
      "";
    return {
      excerpt: [
        start,
        String(ev.location ?? ""),
        String(ev.description ?? "").slice(0, 500),
      ]
        .filter(Boolean)
        .join(" · "),
      externalId: `cal:${String(ev.id ?? "")}`,
      itemType: "calendar_event",
      metadata: { location: ev.location ?? null, start },
      provider: "google",
      service: "calendar",
      sourceUpdatedAt:
        typeof ev.updated === "string" ? new Date(ev.updated) : null,
      title: String(ev.summary ?? "(Sans titre)"),
      url: typeof ev.htmlLink === "string" ? ev.htmlLink : null,
    };
  });
}

async function syncDrive(
  accessToken: string,
  maxItems: number
): Promise<IndexableConnectorItem[]> {
  const cap = Math.min(maxItems, 30);
  const data = await gGet<{ files?: Record<string, unknown>[] }>(
    `https://www.googleapis.com/drive/v3/files?pageSize=${cap}&orderBy=modifiedTime%20desc&q=trashed%20%3D%20false&fields=files(id,name,mimeType,modifiedTime,webViewLink,description)`,
    accessToken
  );
  return (data?.files ?? []).map((f) => ({
    excerpt: [
      String(f.mimeType ?? ""),
      String(f.description ?? "").slice(0, 500),
    ]
      .filter(Boolean)
      .join(" · "),
    externalId: `drive:${String(f.id ?? "")}`,
    itemType: "drive_file",
    metadata: { mimeType: f.mimeType ?? null },
    provider: "google",
    service: "drive",
    sourceUpdatedAt:
      typeof f.modifiedTime === "string" ? new Date(f.modifiedTime) : null,
    title: String(f.name ?? "Fichier Drive"),
    url: typeof f.webViewLink === "string" ? f.webViewLink : null,
  }));
}

async function runGoogleServiceSync(params: {
  accessToken: string;
  maxItems: number;
  service: string;
}) {
  const items =
    params.service === "gmail"
      ? await syncGmail(params.accessToken, params.maxItems)
      : params.service === "calendar"
        ? await syncCalendar(params.accessToken, params.maxItems)
        : params.service === "drive"
          ? await syncDrive(params.accessToken, params.maxItems)
          : [];
  return {
    cursor: { syncedAt: new Date().toISOString() },
    hasMore: false,
    items,
  };
}

export const googleIndexAdapter: ConnectorIndexAdapter = {
  fetchDelta: ({ accessToken, maxItems, service }) =>
    runGoogleServiceSync({ accessToken, maxItems, service }),
  fetchInitial: ({ accessToken, maxItems, service }) =>
    runGoogleServiceSync({ accessToken, maxItems, service }),
  provider: "google",
  services: ["gmail", "calendar", "drive"],
};
