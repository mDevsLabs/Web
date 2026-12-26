// Redaction bornée et récursive des charges utiles d'outils Agent avant
// persistance et restitution (C-15). Masque les clés sensibles reconnues ET
// les secrets présents dans les chaînes racines, tableaux, messages d'erreur
// ou champs métier arbitraires, avec support optionnel d'une allowlist de clés.

const REDACTED = "[REDACTED]";

const SENSITIVE_KEY_RE =
  /secret|token|password|passwd|auth(?:orization)?|api[-_]?key|x[-_]?api[-_]?key|cookie|set[-_]?cookie|credential|private[-_]?key|access[-_]?key|refresh[-_]?token|bearer|session[-_]?id|jwt|oauth|database[-_]?url|connection[-_]?string|client[-_]?secret|hmac|signing[-_]?key|dsn/i;

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);

const PEM_PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;
const DSN_CREDENTIAL_RE =
  /(\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|https?):\/\/)([^/\s:@]+):([^/\s@]+)@/gi;
const AUTH_HEADER_RE =
  /(\b(?:authorization|proxy-authorization)\s*[:=]\s*)(?:bearer|basic|token)\s+[^\s,;]+/gi;
const COOKIE_HEADER_RE = /(\b(?:set-cookie|cookie)\s*[:=]\s*)[^\r\n]+/gi;
const INLINE_SECRET_ASSIGN_RE =
  /(\b(?:access[-_]?token|api[-_]?key|apikey|x[-_]?api[-_]?key|authorization|bearer|client[-_]?secret|cookie|credential|database[-_]?url|connection[-_]?string|dsn|hmac|jwt|oauth|passwd|password|private[-_]?key|refresh[-_]?token|secret|session[-_]?id|signing[-_]?key|token)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const BEARER_OR_BASIC_VALUE_RE =
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const PROVIDER_TOKEN_RE =
  /\b(?:gh[pousr]_[A-Za-z0-9._-]+|github_pat_[A-Za-z0-9._-]+|glpat-[A-Za-z0-9._-]+|xox[baprs]-[A-Za-z0-9._-]+|sk_(?:live|test)_[A-Za-z0-9._-]+|sk-or-[A-Za-z0-9._-]{8,}|(?:sk|pk|rk|mp)-[A-Za-z0-9._-]{8,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|sbp_[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9._-]{10,}\.[A-Za-z0-9._-]{8,})\b/gi;
const URL_QUERY_SECRET_RE = /([?&#]([^=\s&#]+)=)([^&#\s]+)/g;

const MAX_DEPTH = 5;
const MAX_STRING_LENGTH = 10_000;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 100;

export function redactToolText(raw: string): string {
  const truncated = raw.slice(0, MAX_STRING_LENGTH);
  return truncated
    .replace(PEM_PRIVATE_KEY_RE, REDACTED)
    .replace(DSN_CREDENTIAL_RE, `$1${REDACTED}:${REDACTED}@`)
    .replace(AUTH_HEADER_RE, `$1${REDACTED}`)
    .replace(COOKIE_HEADER_RE, `$1${REDACTED}`)
    .replace(INLINE_SECRET_ASSIGN_RE, `$1${REDACTED}`)
    .replace(BEARER_OR_BASIC_VALUE_RE, REDACTED)
    .replace(PROVIDER_TOKEN_RE, REDACTED)
    .replace(URL_QUERY_SECRET_RE, (match, prefix: string, paramKey: string) =>
      SENSITIVE_KEY_RE.test(paramKey) ? `${prefix}${REDACTED}` : match
    );
}

export type SanitizeToolPayloadOptions = {
  /** Allowlist optionnelle des clés racine conservées (les autres sont écartées). */
  allowedKeys?: readonly string[];
};

function sanitizeInner(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  allowedKeys?: ReadonlySet<string>
): unknown {
  if (depth > MAX_DEPTH) return "[TRUNCATED]";
  if (typeof value === "string") return redactToolText(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    try {
      return value
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item) => sanitizeInner(item, depth + 1, seen));
    } finally {
      seen.delete(value);
    }
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    try {
      const out: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(
        value as Record<string, unknown>
      ).slice(0, MAX_OBJECT_KEYS)) {
        if (FORBIDDEN_KEYS.has(key)) continue;
        if (allowedKeys && !allowedKeys.has(key)) continue;
        out[key] = SENSITIVE_KEY_RE.test(key)
          ? REDACTED
          : sanitizeInner(item, depth + 1, seen);
      }
      return out;
    } finally {
      seen.delete(value);
    }
  }
  return value;
}

export function sanitizeToolPayload(
  value: unknown,
  options?: SanitizeToolPayloadOptions
): unknown {
  const allowedKeys = options?.allowedKeys
    ? new Set(options.allowedKeys)
    : undefined;
  return sanitizeInner(value, 0, new WeakSet<object>(), allowedKeys);
}
