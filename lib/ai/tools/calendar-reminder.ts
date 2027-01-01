import { tool } from "ai";
import { z } from "zod";
import {
  buildIcs,
  formatDateInTimeZone,
  googleCalendarUrl,
  outlookCalendarUrl,
} from "@/lib/ai/ics";
import {
  DEFAULT_PLANNING_TIMEZONE,
  isValidIANATimezone,
  resolveLocalInstant,
} from "@/lib/planning/recurrence";

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const OFFSET_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

/** Choisit le premier fuseau IANA valide, sinon `Europe/Paris`. */
export function resolveReliableTimezone(
  candidates: ReadonlyArray<string | null | undefined>
): string {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && isValidIANATimezone(trimmed)) {
      return trimmed;
    }
  }
  return DEFAULT_PLANNING_TIMEZONE;
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  );
}

function isValidTime(h: number, min: number, s: number): boolean {
  return h >= 0 && h <= 23 && min >= 0 && min <= 59 && s >= 0 && s <= 59;
}

type ParsedCalendarInput =
  | { error: string }
  | {
      date: Date;
      isDateOnly: boolean;
      timezoneNote: string | null;
    };

/**
 * Interprète une date/heure ISO sans jamais dépendre du fuseau du serveur.
 * Les dates sans décalage sont résolues dans `timeZone` via `resolveLocalInstant`
 * (gestion exacte des passages heure d'été / heure d'hiver).
 */
export function parseCalendarDateInput(
  raw: string,
  timeZone: string
): ParsedCalendarInput {
  const value = raw.trim();
  if (!value) {
    return { error: "Date vide." };
  }

  const dateOnly = value.match(DATE_ONLY_RE);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { error: `Date invalide : "${raw}".` };
    }
    const { at } = resolveLocalInstant(timeZone, y, m, d, 0, 0);
    return { date: at, isDateOnly: true, timezoneNote: null };
  }

  const naive = value.match(NAIVE_DATETIME_RE);
  if (naive) {
    const y = Number(naive[1]);
    const m = Number(naive[2]);
    const d = Number(naive[3]);
    const hh = Number(naive[4]);
    const mm = Number(naive[5]);
    const ss = naive[6] ? Number(naive[6]) : 0;
    const ms = naive[7] ? Number(naive[7].padEnd(3, "0")) : 0;
    if (!isValidCalendarDate(y, m, d) || !isValidTime(hh, mm, ss)) {
      return { error: `Date ou heure invalide : "${raw}".` };
    }
    const resolved = resolveLocalInstant(timeZone, y, m, d, hh, mm);
    const exactDate = new Date(resolved.at.getTime() + ss * 1000 + ms);
    let timezoneNote: string | null = null;
    if (resolved.resolution.ambiguity === "gap") {
      timezoneNote = `Heure inexistante lors du passage à l'heure d'été (${timeZone}) : décalée automatiquement.`;
    } else if (resolved.resolution.ambiguity === "duplicate") {
      timezoneNote = `Heure ambiguë lors du retour à l'heure d'hiver (${timeZone}) : seconde occurrence retenue.`;
    }
    return { date: exactDate, isDateOnly: false, timezoneNote };
  }

  const withOffset = value.match(OFFSET_DATETIME_RE);
  if (withOffset) {
    const y = Number(withOffset[1]);
    const m = Number(withOffset[2]);
    const d = Number(withOffset[3]);
    const hh = Number(withOffset[4]);
    const mm = Number(withOffset[5]);
    const ss = withOffset[6] ? Number(withOffset[6]) : 0;
    const ms = withOffset[7] ? withOffset[7].padEnd(3, "0") : "";
    const offsetRaw = withOffset[8].toUpperCase();
    if (!isValidCalendarDate(y, m, d) || !isValidTime(hh, mm, ss)) {
      return { error: `Date ou heure invalide : "${raw}".` };
    }
    let normalizedOffset = "Z";
    if (offsetRaw !== "Z") {
      const sign = withOffset[9];
      const offH = Number(withOffset[10]);
      const offM = Number(withOffset[11]);
      if (offH > 23 || offM > 59) {
        return { error: `Décalage horaire invalide : "${raw}".` };
      }
      normalizedOffset = `${sign}${withOffset[10]}:${withOffset[11]}`;
    }
    const normalized = `${withOffset[1]}-${withOffset[2]}-${withOffset[3]}T${withOffset[4]}:${withOffset[5]}:${String(ss).padStart(2, "0")}${ms ? `.${ms}` : ""}${normalizedOffset}`;
    const parsed = new Date(normalized);
    if (Number.isNaN(parsed.getTime())) {
      return { error: `Date invalide : "${raw}".` };
    }
    return { date: parsed, isDateOnly: false, timezoneNote: null };
  }

  return {
    error: `Format de date non reconnu : "${raw}". Utilisez le format ISO 8601 (ex : 2026-07-15T09:00:00).`,
  };
}

// Planificateur d'événements : détecte une date/échéance dans la discussion
// et produit un fichier .ics téléchargeable + liens Google/Outlook pré-remplis.
export function createCalendarReminderTool(options?: {
  userTimezone?: string | null;
}) {
  const defaultTimezone = resolveReliableTimezone([options?.userTimezone]);

  return tool({
    description:
      "Crée un événement d'agenda (réunion, échéance, rendez-vous) détecté dans la conversation et le rend téléchargeable : fichier .ics, lien « Ajouter à Google Calendar » et lien Outlook pré-remplis. Les heures sans décalage sont interprétées dans le fuseau indiqué, sinon celui de l'utilisateur (ou Europe/Paris par défaut), avec gestion des changements d'heure d'été/hiver.",
    execute: async ({
      attendees,
      description,
      end,
      location,
      start,
      timezone,
      title,
    }) => {
      const explicitTz = timezone?.trim();
      if (explicitTz && !isValidIANATimezone(explicitTz)) {
        return {
          error: `Fuseau horaire invalide : "${explicitTz}". Utilisez un identifiant IANA (ex : Europe/Paris, America/New_York).`,
        };
      }
      const effectiveTz = explicitTz || defaultTimezone;

      const parsedStart = parseCalendarDateInput(start, effectiveTz);
      if ("error" in parsedStart) {
        return { error: `Date de début invalide : ${parsedStart.error}` };
      }

      let endDate: Date | null = null;
      let endIsDateOnly = false;
      let endTimezoneNote: string | null = null;
      if (end) {
        const parsedEnd = parseCalendarDateInput(end, effectiveTz);
        if ("error" in parsedEnd) {
          return { error: `Date de fin invalide : ${parsedEnd.error}` };
        }
        if (parsedEnd.date > parsedStart.date) {
          endDate = parsedEnd.date;
          endIsDateOnly = parsedEnd.isDateOnly;
          endTimezoneNote = parsedEnd.timezoneNote;
        }
      }

      const allDay =
        parsedStart.isDateOnly && (endDate === null || endIsDateOnly);
      const notes = [parsedStart.timezoneNote, endTimezoneNote].filter(
        (n): n is string => Boolean(n)
      );

      const event = {
        allDay,
        attendees: attendees && attendees.length > 0 ? attendees : undefined,
        description,
        end: endDate,
        location,
        start: parsedStart.date,
        timeZone: effectiveTz,
        title,
      };

      const ics = buildIcs(event);

      return {
        allDay,
        attendees: attendees ?? [],
        description: description ?? null,
        endDate: endDate ? endDate.toISOString() : null,
        filename: `evenement-${formatDateInTimeZone(parsedStart.date, effectiveTz)}.ics`,
        googleUrl: googleCalendarUrl(event),
        ics,
        location: location ?? null,
        outlookUrl: outlookCalendarUrl(event),
        startDate: parsedStart.date.toISOString(),
        timeZone: effectiveTz,
        ...(notes.length > 0 ? { timezoneNote: notes.join(" ") } : {}),
        title,
      };
    },
    inputSchema: z.object({
      attendees: z
        .array(z.string().email())
        .max(20)
        .optional()
        .describe("E-mails des participants à inviter."),
      description: z
        .string()
        .max(2000)
        .optional()
        .describe("Description / ordre du jour de l'événement."),
      end: z
        .string()
        .optional()
        .describe(
          "Date de fin ISO 8601 (optionnelle ; défaut : 1 h après le début)."
        ),
      location: z
        .string()
        .max(500)
        .optional()
        .describe("Lieu ou lien de visioconférence."),
      start: z
        .string()
        .describe(
          "Date et heure de début en ISO 8601. Une heure locale sans décalage est interprétée dans le fuseau horaire indiqué (ou celui de l'utilisateur, sinon Europe/Paris)."
        ),
      timezone: z
        .string()
        .max(100)
        .optional()
        .describe(
          "Fuseau horaire IANA explicite (ex : Europe/Paris, America/New_York). Laisser vide pour utiliser le fuseau de l'utilisateur ou Europe/Paris par défaut."
        ),
      title: z.string().min(1).max(200).describe("Titre de l'événement."),
    }),
  });
}

export const calendarReminder = createCalendarReminderTool();
