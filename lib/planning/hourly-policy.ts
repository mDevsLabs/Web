/**
 * Politique de granularité horaire des tâches planifiées (mAI, May et Agent).
 *
 * Alignée sur `.github/workflows/cron-hourly.yml` (`0 * * * *`) : les tâches
 * planifiées sont configurables par heure pleine au minimum (`:00`), ou par
 * jour / semaine / mois, jamais à la minute près.
 *
 * Pur et client-safe : partagé entre les formulaires UI, les routes API,
 * l'analyse en langage naturel, les outils IA de May et les tests unitaires.
 */

import { TZDate } from "@date-fns/tz";
import { isValidIANATimezone } from "@/lib/planning/recurrence";

export const HOURLY_ONLY_ERROR_MESSAGE =
  "Les tâches planifiées se configurent uniquement à l'heure pleine (:00), avec une fréquence horaire minimum (heure, jour, semaine ou mois).";

export const FULL_HOUR_OPTIONS: ReadonlyArray<{
  label: string;
  value: number;
}> = Array.from({ length: 24 }, (_, hour) => ({
  label: `${String(hour).padStart(2, "0")}:00`,
  value: hour,
}));

export function formatFullHour(hour: number): string {
  const clamped = Math.min(23, Math.max(0, Math.floor(hour)));
  return `${String(clamped).padStart(2, "0")}:00`;
}

/**
 * Vérifie qu'un instant tombe exactement sur une heure pleine (`minute === 0`,
 * `second === 0`) dans le fuseau IANA indiqué (ou UTC par défaut).
 */
export function isFullHourDate(date: Date, timezone?: string | null): boolean {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return false;
  }
  if (timezone && isValidIANATimezone(timezone)) {
    const local = new TZDate(date.getTime(), timezone);
    return local.getMinutes() === 0 && local.getSeconds() === 0;
  }
  return date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;
}

/**
 * Retourne la prochaine heure pleine strictement future à partir de `from`
 * (ou décalée de `hoursAhead` heures pleines, au minimum 1 heure).
 */
export function nextFullHourDate(
  from: Date = new Date(),
  hoursAhead = 1
): Date {
  const step = Math.max(1, Math.floor(hoursAhead));
  const out = new Date(from.getTime());
  out.setMinutes(0, 0, 0);
  out.setHours(out.getHours() + step);
  return out;
}

/**
 * Aligne une date locale sur l'heure pleine correspondante (`:00`).
 */
export function alignLocalDateToFullHour(date: Date): Date {
  const out = new Date(date.getTime());
  out.setMinutes(0, 0, 0);
  return out;
}

/**
 * Décompose une chaîne locale `YYYY-MM-DDTHH:mm` en `{ date, hour }`.
 */
export function splitLocalDateAndHour(value: string): {
  date: string;
  hour: number;
} {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})/.exec(value.trim());
  if (match) {
    const parsedHour = Number.parseInt(match[2], 10);
    return {
      date: match[1],
      hour:
        Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 23
          ? parsedHour
          : 0,
    };
  }
  const fallback = nextFullHourDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${fallback.getFullYear()}-${pad(fallback.getMonth() + 1)}-${pad(fallback.getDate())}`,
    hour: fallback.getHours(),
  };
}

/**
 * Assemble une date `YYYY-MM-DD` et une heure entière `0..23` en `YYYY-MM-DDTHH:00`.
 */
export function combineLocalDateAndHour(dateStr: string, hour: number): string {
  const clamped = Math.min(23, Math.max(0, Math.floor(hour)));
  return `${dateStr}T${String(clamped).padStart(2, "0")}:00`;
}
