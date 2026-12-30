import {
  DEFAULT_PLANNING_TIMEZONE,
  isValidIANATimezone,
} from "@/lib/planning/recurrence";

// Génération ICS (RFC 5545) sans dépendance : échappement, pliage de lignes,
// UID/DTSTAMP, événements simple ou avec heure de fin, lieu, description, participants.
// Tout calcul de date locale passe par le fuseau de l'événement (défaut Europe/Paris),
// jamais par le fuseau local du serveur.

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// Pliage à 75 octets (RFC 5545 §3.1) — continuation par espace.
function foldLine(line: string): string {
  if (line.length <= 73) {
    return line;
  }
  const parts: string[] = [];
  let rest = line;
  let first = true;
  while (rest.length > (first ? 73 : 74)) {
    const take = first ? 73 : 74;
    parts.push((first ? "" : " ") + rest.slice(0, take));
    rest = rest.slice(take);
    first = false;
  }
  parts.push((first ? "" : " ") + rest);
  return parts.join("\r\n");
}

// F-29 : `ATTENDEE` est une ligne du fichier ICS, pas un champ libre. Une
// adresse contenant `\r\n` fermait la propriété et en injectait une autre
// (`a@b.com\r\nSUMMARY:Hacked`). On n'accepte donc qu'une forme d'adresse
// simple — un `@`, un domaine pointé, aucun caractère de contrôle ni
// séparateur de propriété — et on rejette silencieusement le reste (un
// participant invalide ne doit pas faire échouer tout l'événement).
const ATTENDEE_EMAIL_RE = /^[^\s@<>,;:"\\[\]]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

function sanitizeAttendeeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const value = raw.trim();
  if (!value || value.length > 254 || CONTROL_CHARS_RE.test(value)) {
    return null;
  }
  return ATTENDEE_EMAIL_RE.test(value) ? value : null;
}

function toIcsDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function getLocalPartsInZone(
  date: Date,
  timeZone: string
): { day: number; hour: number; minute: number; month: number; year: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  });
  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    month: read("month"),
    year: read("year"),
  };
}

function resolveEventTimeZone(timeZone?: string | null): string {
  return timeZone && isValidIANATimezone(timeZone)
    ? timeZone
    : DEFAULT_PLANNING_TIMEZONE;
}

/** Date locale `YYYY-MM-DD` dans le fuseau donné (indépendante du serveur). */
export function formatDateInTimeZone(
  date: Date,
  timeZone?: string | null
): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const tz = resolveEventTimeZone(timeZone);
  const { day, month, year } = getLocalPartsInZone(date, tz);
  return `${year}-${pad(month)}-${pad(day)}`;
}

function toIcsDateValueOnly(date: Date, timeZone: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const { day, month, year } = getLocalPartsInZone(date, timeZone);
  return `${year}${pad(month)}${pad(day)}`;
}

// Avance d'un jour calendaire (sans supposer une journée de 24 h : sûr lors
// des passages d'heure d'été/hiver de 23 h ou 25 h).
function nextIcsDateValueOnly(date: Date, timeZone: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const { day, month, year } = getLocalPartsInZone(date, timeZone);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}`;
}

export type IcsEvent = {
  allDay?: boolean;
  attendees?: string[];
  description?: string;
  end?: Date | null;
  location?: string;
  start: Date;
  timeZone?: string;
  title: string;
  uid?: string;
};

function isEventAllDay(event: IcsEvent, timeZone: string): boolean {
  if (event.allDay !== undefined) {
    return event.allDay;
  }
  const { hour, minute } = getLocalPartsInZone(event.start, timeZone);
  return hour === 0 && minute === 0 && !event.end;
}

export function buildIcs(event: IcsEvent): string {
  const uid =
    event.uid ?? `${Date.now()}-${Math.random().toString(36).slice(2, 10)}@mai`;
  const now = new Date();
  const tz = resolveEventTimeZone(event.timeZone);
  const allDay = isEventAllDay(event, tz);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mAI//Calendar Reminder//FR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${toIcsDate(now)}`,
    allDay
      ? `DTSTART;VALUE=DATE:${toIcsDateValueOnly(event.start, tz)}`
      : `DTSTART:${toIcsDate(event.start)}`,
  ];

  if (allDay) {
    const startKey = toIcsDateValueOnly(event.start, tz);
    const endKey = event.end ? toIcsDateValueOnly(event.end, tz) : "";
    const effectiveEndKey =
      endKey && endKey > startKey
        ? endKey
        : nextIcsDateValueOnly(event.start, tz);
    lines.push(`DTEND;VALUE=DATE:${effectiveEndKey}`);
  } else if (event.end) {
    lines.push(`DTEND:${toIcsDate(event.end)}`);
  } else {
    // Durée par défaut : 1 h
    const end = new Date(event.start.getTime() + 60 * 60 * 1000);
    lines.push(`DTEND:${toIcsDate(end)}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
  if (event.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  }
  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  for (const attendee of event.attendees ?? []) {
    const email = sanitizeAttendeeEmail(attendee);
    if (!email) {
      continue;
    }
    lines.push(
      `ATTENDEE;CN=${escapeIcsText(email)}:mailto:${encodeURI(email)}`
    );
  }

  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldLine).join("\r\n");
}

function formatGoogleDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** Lien "Ajouter à Google Calendar" pré-rempli. */
export function googleCalendarUrl(event: IcsEvent): string {
  const tz = resolveEventTimeZone(event.timeZone);
  const allDay = isEventAllDay(event, tz);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    details: event.description ?? "",
    text: event.title,
  });
  if (event.location) {
    params.set("location", event.location);
  }
  if (allDay) {
    const startKey = toIcsDateValueOnly(event.start, tz);
    const endKey = event.end ? toIcsDateValueOnly(event.end, tz) : "";
    const effectiveEndKey =
      endKey && endKey > startKey
        ? endKey
        : nextIcsDateValueOnly(event.start, tz);
    params.set("dates", `${startKey}/${effectiveEndKey}`);
  } else {
    const end = event.end ?? new Date(event.start.getTime() + 60 * 60 * 1000);
    params.set(
      "dates",
      `${formatGoogleDate(event.start)}/${formatGoogleDate(end)}`
    );
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Lien "Ajouter à Outlook" pré-rempli. */
export function outlookCalendarUrl(event: IcsEvent): string {
  const end = event.end ?? new Date(event.start.getTime() + 60 * 60 * 1000);
  const params = new URLSearchParams({
    body: event.description ?? "",
    enddt: end.toISOString(),
    path: "/calendar/action/compose",
    startdt: event.start.toISOString(),
    subject: event.title,
  });
  if (event.location) {
    params.set("location", event.location);
  }
  return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
}
