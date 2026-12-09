// Sécurité des connexions : IP cliente fiable, géolocalisation sans injection,
// et décision d'alerte « nouvelle connexion ».
//
// POURQUOI :
// 1. `auth.ts` lisait `cf-connecting-ip || x-forwarded-for` — première entrée,
//    donc une valeur contrôlée par le client — et remplaçait loopback par
//    `8.8.8.8`. Une IP falsifiée était stockée en base et présentée comme une
//    localisation réelle.
// 2. Cette chaîne était interpolée telle quelle dans
//    `https://ip-api.com/json/${ip}` : une valeur comme `1.2.3.4/../../admin`
//    changeait le chemin et les paramètres de la requête sortante. L'offre
//    gratuite du fournisseur ne sert pas de HTTPS : l'appel échouait toujours,
//    la localisation valait « Lieu inconnu » et un e-mail de « nouvelle
//    connexion » partait à CHAQUE login (fatigue d'alerte).
//
// Le module est pur et sans dépendance serveur : il lit `process.env`/`Deno.env`
// de façon tolérante et n'utilise que `fetch` + `AbortSignal` (présents dans les
// deux runtimes). Aucun fournisseur n'est codé en dur : sans
// `MAI_GEOIP_LOOKUP_URL`, la géolocalisation est simplement désactivée, plutôt
// que remplacée par un service qui échoue.

export const UNKNOWN_IP = "Inconnue";
export const LOCAL_IP = "Local";
export const UNKNOWN_LOCATION = "Lieu inconnu";
export const LOCAL_LOCATION = "Local";

/** Modèle d'URL HTTPS ; `{ip}` est remplacé par l'adresse validée encodée. */
const GEOIP_TEMPLATE_ENV = "MAI_GEOIP_LOOKUP_URL";

export type IpClassification = {
  /** `true` seulement pour une IP publique syntaxiquement valide. */
  geolocatable: boolean;
  ip: string;
};

export type IpLocation = {
  city: string;
  country: string;
  location: string;
};

export type ConnectionLocation = {
  country: string | null;
  ip: string;
  location: string;
};

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-f:]+$/i;

// Copie locale de `lib/net/client-ip.ts` : ce module racine est chargé par le
// runtime Deno (imports avec extension) ET par Next (extension interdite). Les
// deux implémentations appliquent la même règle et sont testées ensemble.
function normalizeClientIp(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let candidate = raw;
  if (candidate.startsWith("[")) {
    const closing = candidate.indexOf("]");
    candidate = closing > 0 ? candidate.slice(1, closing) : candidate;
  } else if (candidate.includes(":")) {
    // « 198.51.100.4:8080 » : le suffixe est un port, pas une adresse IPv6.
    const lastColon = candidate.lastIndexOf(":");
    const hostPart = candidate.slice(0, lastColon);
    const portPart = candidate.slice(lastColon + 1);
    if (IPV4_RE.test(hostPart) && /^\d+$/.test(portPart)) {
      candidate = hostPart;
    }
  }
  candidate = candidate.trim();
  if (IPV4_RE.test(candidate)) {
    const octets = candidate.split(".").map(Number);
    if (octets.every((o) => Number.isInteger(o) && o >= 0 && o <= 255)) {
      return candidate;
    }
    return null;
  }
  if (IPV6_RE.test(candidate) && candidate.includes(":")) {
    return candidate.toLowerCase();
  }
  return null;
}

function readEnv(key: string): string {
  try {
    if (typeof process !== "undefined" && process.env?.[key]) {
      return String(process.env[key]);
    }
  } catch {
    // environnement sans `process` : on tente Deno ci-dessous
  }
  try {
    const deno = (
      globalThis as { Deno?: { env?: { get?: (k: string) => string } } }
    ).Deno;
    if (deno?.env?.get) {
      return deno.env.get(key) || "";
    }
  } catch {
    // pas de permission d'environnement : désactivation propre
  }
  return "";
}

/** Plages privées, loopback, lien-local et CGNAT : rien à géolocaliser. */
export function isPrivateOrLoopbackIp(ip: string): boolean {
  const value = String(ip || "")
    .trim()
    .toLowerCase();
  if (!value) return true;
  if (value === "::1" || value === "::" || value === "0.0.0.0") return true;

  if (value.includes(":")) {
    if (value.startsWith("::ffff:")) {
      return isPrivateOrLoopbackIp(value.slice(7));
    }
    // fc00::/7 (unique local) et fe80::/10 (lien-local).
    if (value.startsWith("fc") || value.startsWith("fd")) return true;
    if (/^fe[89ab]/.test(value)) return true;
    return false;
  }

  const octets = value.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)
  ) {
    // Une forme non IPv4 valide ne doit jamais être géolocalisée.
    return true;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Valide et classe une IP brute (en-tête ou valeur enregistrée).
 *
 * Une IP illisible n'est jamais conservée telle quelle : `1.2.3.4/../../admin`
 * devient `Inconnue`. Une IP privée/loopback devient `Local`.
 */
export function classifyClientIp(
  raw: string | null | undefined
): IpClassification {
  const normalized = normalizeClientIp(raw);
  if (!normalized || normalized === "unknown") {
    return { geolocatable: false, ip: UNKNOWN_IP };
  }
  if (isPrivateOrLoopbackIp(normalized)) {
    return { geolocatable: false, ip: LOCAL_IP };
  }
  return { geolocatable: true, ip: normalized };
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

/**
 * Géolocalise une IP PUBLIQUE au moyen du fournisseur configuré.
 *
 * Renvoie `null` (sans aucune requête réseau) quand l'IP est privée, invalide,
 * ou quand aucun fournisseur HTTPS n'est configuré. L'URL est construite par
 * substitution encodée : aucune valeur d'en-tête n'entre dans le chemin.
 */
export async function lookupIpLocation(ip: string): Promise<IpLocation | null> {
  const classification = classifyClientIp(ip);
  if (!classification.geolocatable) return null;

  const template = readEnv(GEOIP_TEMPLATE_ENV).trim();
  if (!template?.includes("{ip}")) return null;

  let url: URL;
  try {
    url = new URL(
      template.replaceAll("{ip}", encodeURIComponent(classification.ip))
    );
  } catch {
    return null;
  }
  // HTTP en clair transmettrait l'adresse observée à un tiers : refus.
  if (url.protocol !== "https:") return null;

  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json", "User-Agent": "mAI/1.0" },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    if (data.status === "fail") return null;

    const city = firstString(data.city);
    const country = firstString(data.country, data.country_name);
    if (!city && !country) return null;
    return {
      city,
      country,
      location: city && country ? `${city}, ${country}` : country || city,
    };
  } catch {
    // Panne ou délai dépassé : pas de localisation inventée.
    return null;
  }
}

/**
 * Résout l'IP à enregistrer et le libellé de localisation affiché.
 *
 * Une IP privée/loopback est stockée `Local` et n'est jamais envoyée à un
 * fournisseur : le remplacement par `8.8.8.8` persistait une donnée fausse.
 */
export async function resolveConnectionLocation(
  rawIp: string | null | undefined
): Promise<ConnectionLocation> {
  const classification = classifyClientIp(rawIp);
  if (!classification.geolocatable) {
    return {
      country: null,
      ip: classification.ip,
      location:
        classification.ip === LOCAL_IP ? LOCAL_LOCATION : UNKNOWN_LOCATION,
    };
  }
  const geo = await lookupIpLocation(classification.ip);
  return {
    country: geo?.country || null,
    ip: classification.ip,
    location: geo?.location || UNKNOWN_LOCATION,
  };
}

/**
 * Décide si une alerte de nouvelle connexion doit partir.
 *
 * Règle : sans historique, ou depuis un appareil inconnu, l'alerte est utile.
 * Un appareil déjà connu mais sans pays fiable (géolocalisation désactivée ou
 * en panne) ne déclenche RIEN — c'est exactement le cas qui envoyait un e-mail
 * à chaque login sur « Lieu inconnu ».
 */
export function shouldAlertNewLogin(params: {
  country: string | null;
  deviceName: string;
  pastDevices: Array<{
    device_name?: string | null;
    location?: string | null;
  }>;
}): boolean {
  const { country, deviceName, pastDevices } = params;
  if (pastDevices.length === 0) return true;

  const knownDevice = pastDevices.some(
    (device) => String(device.device_name || "") === deviceName
  );
  if (!knownDevice) return true;
  if (!country) return false;

  return !pastDevices.some(
    (device) =>
      typeof device.location === "string" && device.location.includes(country)
  );
}
