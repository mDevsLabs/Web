// Redaction bornée des charges utiles d'outils Agent avant persistance et
// restitution (C-15). Évite de stocker ou renvoyer des jetons, mots de passe,
// clés API ou en-têtes d'autorisation en clair dans `ToolExecution`.

const SENSITIVE_KEY_RE =
  /secret|token|password|passwd|authorization|api.?key|cookie|credential|private.?key|access.?key|refresh.?token/i;

const MAX_DEPTH = 5;
const MAX_STRING_LENGTH = 10_000;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 100;

export function sanitizeToolPayload(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[TRUNCATED]";
  if (typeof value === "string") return value.slice(0, MAX_STRING_LENGTH);
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => sanitizeToolPayload(item, depth + 1));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, MAX_OBJECT_KEYS)
        .map(([key, item]) => [
          key,
          SENSITIVE_KEY_RE.test(key)
            ? "[REDACTED]"
            : sanitizeToolPayload(item, depth + 1),
        ])
    );
  }
  return value;
}
