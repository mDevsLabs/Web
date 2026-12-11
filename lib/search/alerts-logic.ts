import {
  MAI_SEARCH_LANGUAGES,
  MAI_SEARCH_SOURCE_KEYS,
  type MaiSearchLanguage,
  type MaiSearchSourceKey,
  resolveMaiSearchResultCount,
} from "@/lib/search/sources";

/**
 * Logique pure (client-safe et testable sans DB) des veilles mAI Search :
 * calcul d'échéance par fuseau IANA, déduplication d'empreintes de digest et
 * résolution serveur bornée par les préférences et le forfait.
 */

export type SearchAlertFrequency = "daily" | "weekly";

export type AlertDigestHit = {
  title: string;
  url: string;
};

const ALLOWED_SOURCES = new Set<string>(MAI_SEARCH_SOURCE_KEYS);
const ALLOWED_LANGS = new Set<string>(MAI_SEARCH_LANGUAGES);

export function normalizeAlertTimeZone(raw?: string | null): string {
  const candidate = raw?.trim() || "Europe/Paris";
  try {
    Intl.DateTimeFormat("fr-FR", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return "Europe/Paris";
  }
}

export function normalizeAlertLanguage(raw?: string | null): MaiSearchLanguage {
  const clean = (raw || "fr").trim().toLowerCase();
  return ALLOWED_LANGS.has(clean) ? (clean as MaiSearchLanguage) : "fr";
}

/**
 * Résout sources et volume d'une veille en appliquant la règle §1.8 :
 * le serveur tranche, la préférence du compte est un plafond que le client
 * peut rétrécir mais jamais élargir, et un forfait illisible retombe sur `free`.
 */
export function resolveAlertSearchConfig(params: {
  preferredCount?: number | null;
  preferredSources?: string[] | null;
  requestedCount?: number | null;
  requestedSources?: string[] | null;
  tier?: string | null;
}): { count: number; sources: MaiSearchSourceKey[] } {
  const ceiling = (
    params.preferredSources && params.preferredSources.length > 0
      ? params.preferredSources
      : ["web", "news"]
  ).filter((s): s is MaiSearchSourceKey => ALLOWED_SOURCES.has(s));

  const effectiveCeiling: MaiSearchSourceKey[] =
    ceiling.length > 0 ? ceiling : ["web", "news"];
  const ceilingSet = new Set<MaiSearchSourceKey>(effectiveCeiling);

  const requested = (params.requestedSources ?? []).filter(
    (s): s is MaiSearchSourceKey =>
      ALLOWED_SOURCES.has(s) && ceilingSet.has(s as MaiSearchSourceKey)
  );

  const sources: MaiSearchSourceKey[] =
    requested.length > 0 ? [...new Set(requested)] : effectiveCeiling;

  const count = resolveMaiSearchResultCount({
    preferred: params.preferredCount ?? undefined,
    requested: params.requestedCount ?? undefined,
    tier: params.tier,
  });

  return { count, sources };
}

/**
 * Calcule la prochaine échéance (08:00 heure locale dans `timezone`) après
 * `from`. Un pas d'un jour (`daily`) ou sept jours (`weekly`) est appliqué.
 */
export function computeNextAlertRunAt(params: {
  frequency: SearchAlertFrequency;
  from?: Date;
  hour?: number;
  timezone?: string | null;
}): Date {
  const tz = normalizeAlertTimeZone(params.timezone);
  const base = params.from ? new Date(params.from.getTime()) : new Date();
  const targetHour = params.hour ?? 8;
  const daysToAdd = params.frequency === "weekly" ? 7 : 1;

  // On avance d'abord de N jours puis on ajuste à l'heure locale cible (08:00).
  const candidate = new Date(base.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone: tz,
    year: "numeric",
  }).formatToParts(candidate);

  const localHour = Number(parts.find((p) => p.type === "hour")?.value ?? 8);
  const localMinute = Number(
    parts.find((p) => p.type === "minute")?.value ?? 0
  );

  const deltaMs =
    (targetHour - localHour) * 60 * 60 * 1000 - localMinute * 60 * 1000;
  const aligned = new Date(candidate.getTime() + deltaMs);
  aligned.setUTCSeconds(0, 0);

  // Sécurité : jamais dans le passé (changement d'heure ou appel proche).
  if (aligned.getTime() <= base.getTime() + 60_000) {
    return new Date(aligned.getTime() + 24 * 60 * 60 * 1000);
  }
  return aligned;
}

/** Empreinte stable d'une URL (FNV-1a 64 bits en hex, sans dépendance Node). */
export function hashAlertUrl(rawUrl: string): string {
  const canonical = rawUrl.trim().toLowerCase().replace(/#.*$/, "");
  let h1 = 0x81_1c_9d_c5;
  let h2 = 0x9e_37_79_b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01_00_01_93);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85_eb_ca_6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

/** Compare les résultats courants aux empreintes déjà vues et déduplique. */
export function diffAlertDigest(
  previousHashes: readonly string[],
  hits: readonly AlertDigestHit[],
  maxStoredHashes = 200
): {
  newHits: AlertDigestHit[];
  nextHashes: string[];
  preview: AlertDigestHit[];
} {
  const seen = new Set(previousHashes);
  const newHits: AlertDigestHit[] = [];
  const addedHashes: string[] = [];

  for (const hit of hits) {
    if (!hit.url?.trim()) {
      continue;
    }
    const hash = hashAlertUrl(hit.url);
    if (seen.has(hash)) {
      continue;
    }
    seen.add(hash);
    addedHashes.push(hash);
    newHits.push({
      title: (hit.title || hit.url).trim().slice(0, 180),
      url: hit.url.trim(),
    });
  }

  const nextHashes = [...addedHashes, ...previousHashes].slice(
    0,
    maxStoredHashes
  );
  const preview = newHits.slice(0, 5);
  return { newHits, nextHashes, preview };
}

/** Clé de jour locale `YYYY-MM-DD` pour déduplication des notifications. */
export function alertDayKey(date: Date, timezone?: string | null): string {
  const tz = normalizeAlertTimeZone(timezone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: tz,
    year: "numeric",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}
