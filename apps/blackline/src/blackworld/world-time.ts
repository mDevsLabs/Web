/**
 * ============================================================================
 * HORLOGE TEMPS RÉEL & CYCLE JOUR/NUIT ASTRONOMIQUE (PUR TS)
 * ============================================================================
 *
 * BlackWorld suit exclusivement l'heure locale du joueur : aucun mode manuel.
 * La position du soleil est calculée selon la date (déclinaison saisonnière et
 * équation du temps), calibrée sur la France métropolitaine : en décembre il
 * fait nuit vers 17 h, en juin le jour se lève vers 6 h et se couche vers 22 h.
 */

export type WorldPhase = 'NUIT' | 'AUBE' | 'JOUR' | 'CRÉPUSCULE';

/** Latitude / longitude de référence (centre de la France métropolitaine). */
export const BLACKOWL_LATITUDE_DEG = 46.6;
export const BLACKOWL_LONGITUDE_DEG = 2.35;

/** Facteur de luminosité minimal (pleine nuit) et maximal (plein jour). */
export const NIGHT_DAY_FACTOR = 0.16;

const DEG = Math.PI / 180;

export function realTimeHours(date = new Date()): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const now = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((now - start) / 86_400_000);
}

/** Déclinaison solaire (radians) et équation du temps (minutes) pour la date. */
function solarParams(date: Date): { declination: number; eotMinutes: number } {
  const n = dayOfYear(date);
  const declination = -23.44 * DEG * Math.cos(((2 * Math.PI) / 365) * (n + 10));
  const b = ((2 * Math.PI) / 364) * (n - 81);
  const eotMinutes = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  return { declination, eotMinutes };
}

/** Midi solaire en heure locale de l'appareil (gère automatiquement l'heure d'été). */
export function solarNoonHours(date = new Date()): number {
  const { eotMinutes } = solarParams(date);
  const utcOffsetHours = -date.getTimezoneOffset() / 60;
  return 12 - BLACKOWL_LONGITUDE_DEG / 15 - eotMinutes / 60 + utcOffsetHours;
}

/** Hauteur du soleil au-dessus de l'horizon, en degrés (négative la nuit). */
export function sunAltitudeDeg(date = new Date()): number {
  const { declination } = solarParams(date);
  const lat = BLACKOWL_LATITUDE_DEG * DEG;
  const hourAngle = (realTimeHours(date) - solarNoonHours(date)) * 15 * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;
}

/**
 * Heure locale (décimale) où le soleil franchit `altitudeDeg` le matin et le soir.
 * `null` si le soleil ne l'atteint jamais ce jour-là.
 */
function crossingHours(date: Date, altitudeDeg: number): { morning: number; evening: number } | null {
  const { declination } = solarParams(date);
  const lat = BLACKOWL_LATITUDE_DEG * DEG;
  const cosH =
    (Math.sin(altitudeDeg * DEG) - Math.sin(lat) * Math.sin(declination)) / (Math.cos(lat) * Math.cos(declination));
  if (cosH < -1 || cosH > 1) return null;
  const halfDay = Math.acos(cosH) / DEG / 15;
  const noon = solarNoonHours(date);
  return { morning: noon - halfDay, evening: noon + halfDay };
}

export interface SolarTimes {
  /** Début de l'aube civile (soleil à −6°). */
  dawn: number;
  sunrise: number;
  solarNoon: number;
  sunset: number;
  /** Fin du crépuscule civil (soleil à −6°). */
  dusk: number;
}

/** Horaires solaires du jour (heures locales décimales). */
export function solarTimes(date = new Date()): SolarTimes {
  const noon = solarNoonHours(date);
  const sun = crossingHours(date, -0.833) ?? { morning: noon - 6, evening: noon + 6 };
  const civil = crossingHours(date, -6) ?? { morning: sun.morning - 0.6, evening: sun.evening + 0.6 };
  return { dawn: civil.morning, sunrise: sun.morning, solarNoon: noon, sunset: sun.evening, dusk: civil.evening };
}

/** Formate une heure décimale en « HH:MM ». */
export function formatHours(hours: number): string {
  const total = Math.round((((hours % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Facteur de luminosité (0.16 nuit .. 1.0 plein jour) dérivé de la hauteur réelle
 * du soleil : nuit noire sous −9°, transition douce pendant l'aube / le crépuscule
 * civils, plein jour au-delà de ~12°, léger gain jusqu'au zénith.
 */
export function realTimeDayFactor(date = new Date()): number {
  const alt = sunAltitudeDeg(date);
  const rise = smoothstep(-9, 12, alt);
  const zenith = smoothstep(12, 45, alt);
  return NIGHT_DAY_FACTOR + (0.92 - NIGHT_DAY_FACTOR) * rise + 0.08 * zenith;
}

/** Balancement azimutal du soleil : 1 au midi solaire, −1 au minuit solaire. */
export function realTimeSolarSwing(date = new Date()): number {
  return Math.cos(((realTimeHours(date) - solarNoonHours(date)) / 12) * Math.PI);
}

/**
 * Part relative des logements éclairés (0..1) selon l'heure : soirée animée,
 * extinction progressive après 23 h, creux entre 2 h et 5 h, réveil au petit matin.
 */
export function windowOccupancy(date = new Date()): number {
  const h = realTimeHours(date);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
  if (h >= 17 && h < 23) return 1;
  if (h >= 23) return lerp(1, 0.3, (h - 23) / 3);
  if (h < 2) return lerp(1, 0.3, (h + 1) / 3);
  if (h < 5) return 0.3;
  if (h < 7.5) return lerp(0.3, 0.75, (h - 5) / 2.5);
  return 0.75;
}

/** Phase du jour : AUBE le matin et CRÉPUSCULE le soir quand le soleil est entre −6° et +6°. */
export function worldPhaseLabel(date = new Date()): WorldPhase {
  const alt = sunAltitudeDeg(date);
  if (alt < -6) return 'NUIT';
  if (alt >= 6) return 'JOUR';
  return realTimeHours(date) < solarNoonHours(date) ? 'AUBE' : 'CRÉPUSCULE';
}

export function formatRealWorldClock(date = new Date()): {
  time: string;
  shortTime: string;
  dayName: string;
  dateLabel: string;
  shortDate: string;
} {
  const pad = (n: number) => String(n).padStart(2, '0');
  const shortTime = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const time = `${shortTime}:${pad(date.getSeconds())}`;
  try {
    const dayName = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' }).format(date);
    const dateLabel = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    const shortDate = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(date);
    return {
      time,
      shortTime,
      dayName: dayName.charAt(0).toUpperCase() + dayName.slice(1),
      dateLabel: dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1),
      shortDate: shortDate.charAt(0).toUpperCase() + shortDate.slice(1),
    };
  } catch {
    return {
      time,
      shortTime,
      dayName: 'Aujourd’hui',
      dateLabel: `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`,
      shortDate: `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`,
    };
  }
}
