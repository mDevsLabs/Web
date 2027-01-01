import { tool } from "ai";
import { z } from "zod";
import { getIntegrationProvider } from "@/lib/integrations/providers";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import type { PluginToolDeps } from "../../../core/types";
import {
  bearerFor,
  callAuthorized,
  clampLimit,
  encodeSegment,
} from "../../../shared/authorized-api";
import { sourceRef } from "../../../shared/public-api";

/**
 * Google Agenda (GO-3) : lecture agendas, événements, disponibilités ;
 * création/modification avec approbation. Aucune suppression automatique.
 */

const descriptor = getIntegrationProvider("google")!;
const CAL_BASE = "https://www.googleapis.com/calendar/v3";

function calendarListCalendars(deps: PluginToolDeps) {
  return tool({
    description: "Liste les agendas Google de votre compte.",
    execute: async () => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<{
        items?: Record<string, unknown>[];
      }>({
        accessToken: token.data,
        base: CAL_BASE,
        descriptor,
        path: "/users/me/calendarList",
        query: { maxResults: 30 },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      return {
        calendars: (res.data.items ?? []).map((c) => ({
          id: c.id,
          primary: Boolean(c.primary),
          summary: c.summary,
          timeZone: c.timeZone ?? null,
        })),
        source: sourceRef("https://calendar.google.com", "Google Agenda"),
      };
    },
    inputSchema: z.object({}),
  });
}

function calendarListEvents(deps: PluginToolDeps) {
  return tool({
    description:
      "Liste les événements d'un agenda Google sur une plage de dates ISO.",
    execute: async ({ calendarId, maxResults, timeMax, timeMin }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const calId = calendarId ?? "primary";
      const limit = clampLimit(maxResults, 15, 40);
      const res = await callAuthorized<{
        items?: Record<string, unknown>[];
      }>({
        accessToken: token.data,
        base: CAL_BASE,
        descriptor,
        path: `/calendars/${encodeSegment(calId)}/events`,
        query: {
          maxResults: limit,
          orderBy: "startTime",
          singleEvents: "true",
          timeMax,
          timeMin: timeMin ?? new Date().toISOString(),
        },
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const events = (res.data.items ?? []).map((ev) => {
        const start = ev.start as
          | { date?: string; dateTime?: string }
          | undefined;
        const end = ev.end as { date?: string; dateTime?: string } | undefined;
        return {
          description: ev.description
            ? wrapUntrustedContent(String(ev.description), 800)
            : "",
          end: end?.dateTime ?? end?.date ?? null,
          id: ev.id,
          location: ev.location ?? null,
          start: start?.dateTime ?? start?.date ?? null,
          summary: String(ev.summary ?? "(Sans titre)"),
          url: typeof ev.htmlLink === "string" ? ev.htmlLink : null,
        };
      });
      return {
        connectorCards: events.slice(0, 4).map((ev) => ({
          kind: "calendar_event" as const,
          meta: ev.start
            ? String(ev.start).slice(0, 16).replace("T", " ")
            : undefined,
          provider: "Google Agenda",
          subtitle: ev.location ? String(ev.location) : undefined,
          title: ev.summary,
          tone: "info" as const,
          url: ev.url,
        })),
        events,
        source: sourceRef("https://calendar.google.com", "Google Agenda"),
      };
    },
    inputSchema: z.object({
      calendarId: z.string().max(200).optional(),
      maxResults: z.number().int().min(1).max(40).optional(),
      timeMax: z.string().max(64).optional(),
      timeMin: z.string().max(64).optional(),
    }),
  });
}

function calendarFindFreeSlots(deps: PluginToolDeps) {
  return tool({
    description:
      "Interroge les plages occupées / libres (freebusy) de votre agenda principal.",
    execute: async ({ timeMax, timeMin }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<{
        calendars?: Record<
          string,
          { busy?: Array<{ end: string; start: string }> }
        >;
      }>({
        accessToken: token.data,
        base: CAL_BASE,
        body: JSON.stringify({
          items: [{ id: "primary" }],
          timeMax,
          timeMin,
        }),
        descriptor,
        method: "POST",
        path: "/freeBusy",
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      const busy = res.data.calendars?.primary?.busy ?? [];
      return {
        busySlots: busy,
        source: sourceRef(
          "https://calendar.google.com",
          "Disponibilités Agenda"
        ),
        timeMax,
        timeMin,
      };
    },
    inputSchema: z.object({
      timeMax: z.string().min(10).max(64),
      timeMin: z.string().min(10).max(64),
    }),
  });
}

function calendarCreateEvent(deps: PluginToolDeps) {
  return tool({
    description:
      "Crée un événement dans Google Agenda. Écriture soumise à approbation.",
    execute: async ({
      calendarId,
      description,
      endIso,
      location,
      startIso,
      summary,
    }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: CAL_BASE,
        body: JSON.stringify({
          description,
          end: { dateTime: endIso },
          location,
          start: { dateTime: startIso },
          summary,
        }),
        descriptor,
        method: "POST",
        path: `/calendars/${encodeSegment(calendarId ?? "primary")}/events`,
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      return {
        created: true,
        eventId: res.data.id,
        source: sourceRef(
          String(res.data.htmlLink ?? "https://calendar.google.com"),
          "Événement Google Agenda"
        ),
        url: res.data.htmlLink ?? null,
      };
    },
    inputSchema: z.object({
      calendarId: z.string().max(200).optional(),
      description: z.string().max(4000).optional(),
      endIso: z.string().min(10).max(64),
      location: z.string().max(240).optional(),
      startIso: z.string().min(10).max(64),
      summary: z.string().min(1).max(240),
    }),
  });
}

function calendarUpdateEvent(deps: PluginToolDeps) {
  return tool({
    description:
      "Modifie un événement existant dans Google Agenda. Soumis à approbation.",
    execute: async ({
      calendarId,
      description,
      endIso,
      eventId,
      location,
      startIso,
      summary,
    }) => {
      const token = await bearerFor(deps, "google");
      if (!token.ok) return { error: token.error };
      const patch: Record<string, unknown> = {};
      if (summary !== undefined) patch.summary = summary;
      if (description !== undefined) patch.description = description;
      if (location !== undefined) patch.location = location;
      if (startIso !== undefined) patch.start = { dateTime: startIso };
      if (endIso !== undefined) patch.end = { dateTime: endIso };
      const res = await callAuthorized<Record<string, unknown>>({
        accessToken: token.data,
        base: CAL_BASE,
        body: JSON.stringify(patch),
        descriptor,
        method: "PATCH",
        path: `/calendars/${encodeSegment(calendarId ?? "primary")}/events/${encodeSegment(eventId)}`,
        signal: deps.signal,
      });
      if (!res.ok) return { error: res.error };
      return {
        eventId: res.data.id ?? eventId,
        source: sourceRef(
          String(res.data.htmlLink ?? "https://calendar.google.com"),
          "Événement Google Agenda"
        ),
        updated: true,
        url: res.data.htmlLink ?? null,
      };
    },
    inputSchema: z.object({
      calendarId: z.string().max(200).optional(),
      description: z.string().max(4000).optional(),
      endIso: z.string().min(10).max(64).optional(),
      eventId: z.string().min(2).max(200),
      location: z.string().max(240).optional(),
      startIso: z.string().min(10).max(64).optional(),
      summary: z.string().min(1).max(240).optional(),
    }),
  });
}

export function createCalendarTools(deps: PluginToolDeps) {
  return {
    calendarCreateEvent: calendarCreateEvent(deps),
    calendarFindFreeSlots: calendarFindFreeSlots(deps),
    calendarListCalendars: calendarListCalendars(deps),
    calendarListEvents: calendarListEvents(deps),
    calendarUpdateEvent: calendarUpdateEvent(deps),
  };
}
